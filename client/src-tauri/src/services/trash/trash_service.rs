use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use common::structs::{AppEvent, ChangeSource, RepoChanged, RepoPath, TrashItem};
use tauri_plugin_curia::curia;
use uuid::Uuid;
use walkdir::WalkDir;

use super::TrashRecord;
use crate::app_paths::AppPaths;
use crate::events::EventBus;
use crate::services::files::{
    AtomicFile, EntryMover, FileRetry, FreeName, NoteFolder, OpenRepo, PathGuard, RepoRecovery,
};
use crate::services::links::{FileSet, RestoredLinks};
use crate::services::repos::RepoService;

// Deleted entries, in the app data, one folder for each repo. Each item is a folder with the entry
// as it was and a file that tells where it came from. All disk work is off the async threads.
#[derive(Clone)]
pub struct TrashService {
    paths: AppPaths,
    repos: Arc<RepoService>,
    events: EventBus,
}

impl TrashService {
    const HOUR_MS: u64 = 60 * 60 * 1000;
    const DAY_MS: u64 = 24 * Self::HOUR_MS;
    const KEEP_MS: u64 = 30 * Self::DAY_MS;
    const ITEM: &'static str = "item.json";
    const CONTENT: &'static str = "content";
    // The attachments of a deleted note, as they were in its folder.
    const BESIDE: &'static str = "beside";

    pub fn new(paths: AppPaths, repos: Arc<RepoService>, events: EventBus) -> Self {
        Self {
            paths,
            repos,
            events,
        }
    }

    pub fn new_shared(paths: AppPaths, repos: Arc<RepoService>, events: EventBus) -> Arc<Self> {
        Arc::new(Self::new(paths, repos, events))
    }

    // Moves a file or a folder out of the repo into the trash.
    pub async fn add(&self, repo_id: &str, path: RepoPath) -> Result<TrashItem, anyhow::Error> {
        self.add_with(repo_id, path, Vec::new()).await
    }

    // As `add`. `beside` are files of the attachments folder of a note that go with it.
    pub async fn add_with(
        &self,
        repo_id: &str,
        path: RepoPath,
        beside: Vec<RepoPath>,
    ) -> Result<TrashItem, anyhow::Error> {
        let id = repo_id.to_string();
        self.locked(repo_id, move |trash| trash.move_in(&id, path, beside))
            .await
    }

    // The newest first.
    pub async fn list(&self, repo_id: &str) -> Result<Vec<TrashItem>, anyhow::Error> {
        let id = repo_id.to_string();
        self.locked(repo_id, move |trash| trash.newest_first(&id))
            .await
    }

    // Gives the path that the entry has now. A name that is in use gets a number.
    pub async fn restore(&self, repo_id: &str, id: &str) -> Result<String, anyhow::Error> {
        let (repo, id) = (repo_id.to_string(), id.to_string());
        self.locked(repo_id, move |trash| trash.move_out(&repo, &id))
            .await
    }

    // A copy of a file that stays where it is, as an item like any other. It blocks, and the
    // caller holds the write lock of the repo, so that the file cannot change between the copy and
    // what follows.
    pub(crate) fn keep_copy(
        &self,
        repo_id: &str,
        path: &RepoPath,
        bytes: &[u8],
    ) -> Result<TrashItem, anyhow::Error> {
        let record = Self::record(path, bytes.len() as u64);
        let folder = self.folder(repo_id)?.join(&record.item.id);
        fs::create_dir_all(&folder)?;
        let kept = Self::store(&folder, &record)
            .and_then(|()| AtomicFile::write(&folder.join(Self::CONTENT), bytes));
        if let Err(e) = kept {
            let _ = fs::remove_dir_all(&folder);
            return Err(e);
        }
        self.purge_old(repo_id, record.item.deleted_ms);
        Ok(record.item)
    }

    // The bytes of the item, when it is still in the trash and came from `path`. It blocks, and
    // the caller holds the write lock of the repo.
    pub(crate) fn read_copy(
        &self,
        repo_id: &str,
        item_id: &str,
        path: &RepoPath,
    ) -> Result<Option<Vec<u8>>, anyhow::Error> {
        match self.find(repo_id, item_id)? {
            Some((folder, item)) if item.path == path.as_str() => {
                let bytes = FileRetry::read(&folder.join(Self::CONTENT));
                Ok(Some(bytes.map_err(FileRetry::explain)?))
            }
            _ => Ok(None),
        }
    }

    // Removes an item for good. It blocks, and the caller holds the write lock of the repo.
    pub(crate) fn drop_copy(&self, repo_id: &str, item_id: &str) -> Result<(), anyhow::Error> {
        if let Some((folder, _)) = self.find(repo_id, item_id)? {
            fs::remove_dir_all(folder)?;
        }
        Ok(())
    }

    // Runs `work` on a thread that may block, with the write lock of the repo.
    async fn locked<T: Send + 'static>(
        &self,
        repo_id: &str,
        work: impl FnOnce(Self) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let held = self.repos.write_lock(repo_id).lock_owned().await;
        let trash = self.clone();
        tokio::task::spawn_blocking(move || {
            let _held = held;
            work(trash)
        })
        .await?
    }

    fn move_in(
        &self,
        repo_id: &str,
        path: RepoPath,
        beside: Vec<RepoPath>,
    ) -> Result<TrashItem, anyhow::Error> {
        let repo = self.open(repo_id)?;
        let entry = repo.guard.entry(&path)?;
        if entry.symlink_metadata()?.is_symlink() {
            anyhow::bail!("this is a link; change it outside Folium");
        }
        let size: u64 = WalkDir::new(&entry)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|found| found.file_type().is_file())
            .filter_map(|found| found.metadata().ok())
            .map(|metadata| metadata.len())
            .sum();
        let size = size
            + beside
                .iter()
                .filter_map(|file| file.to_path(repo.guard.root()).metadata().ok())
                .map(|metadata| metadata.len())
                .sum::<u64>();
        let record = Self::record(&path, size);
        let item = record.item.clone();

        let folder = self.folder(repo_id)?.join(&item.id);
        fs::create_dir_all(&folder)?;
        Self::store(&folder, &record)?;
        let content = folder.join(Self::CONTENT);
        let moved = repo.writing(&[&path], || EntryMover::move_entry(&entry, &content));
        if let Err(e) = moved {
            // The record goes only when it holds no file.
            if !content.exists() {
                let _ = fs::remove_dir_all(&folder);
            }
            return Err(e);
        }
        self.move_beside(&repo, &path, beside, &folder.join(Self::BESIDE));
        self.purge_old(repo_id, item.deleted_ms);
        Ok(item)
    }

    // The note is in the trash by now, so a file that cannot follow stays where it is.
    fn move_beside(&self, repo: &OpenRepo, note: &RepoPath, beside: Vec<RepoPath>, to: &Path) {
        let root = repo.guard.root();
        let Ok(folder) = NoteFolder::of(note) else {
            return;
        };
        for file in &beside {
            let Some(inside) = file.as_str().strip_prefix(&format!("{folder}/")) else {
                continue;
            };
            let target = to.join(inside);
            let moved = repo.writing(&[file], || {
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                EntryMover::move_entry(&repo.guard.entry(file)?, &target)
            });
            if let Err(e) = moved {
                curia::warn!("an attachment stays", { "repo_id": repo.id.as_str(), "error": e.to_string() });
            }
        }
        if !beside.is_empty() {
            NoteFolder::prune(root, &folder);
        }
        if let Some(holding) = NoteFolder::holding(note) {
            NoteFolder::prune(root, &holding);
        }
    }

    // The note whose folder takes the attachments back. The old one, when it has none of these
    // names, so that every link in the note leads where it led.
    fn home(
        repo: &OpenRepo,
        from: &Path,
        old: &RepoPath,
        new: &RepoPath,
    ) -> Result<RepoPath, anyhow::Error> {
        let folder = NoteFolder::of(old)?.to_path(repo.guard.root());
        for entry in WalkDir::new(from) {
            let entry = entry?;
            if !entry.file_type().is_dir()
                && folder
                    .join(entry.path().strip_prefix(from)?)
                    .symlink_metadata()
                    .is_ok()
            {
                return Ok(new.clone());
            }
        }
        Ok(old.clone())
    }

    // Puts the attachments of a note back into its folder, under names that are free there. Each
    // file that is back goes into `moved`, by the path it had and the path it has now.
    fn restore_beside(
        &self,
        repo: &OpenRepo,
        from: &Path,
        note: &RepoPath,
        original: &RepoPath,
        moved: &mut Vec<(String, String)>,
    ) -> Result<(), anyhow::Error> {
        let folder = NoteFolder::of(note)?;
        let had = NoteFolder::of(original)?;
        let mut taken = HashSet::new();
        for entry in WalkDir::new(from).sort_by_file_name() {
            let entry = entry?;
            if entry.file_type().is_dir() {
                continue;
            }
            let inside = entry.path().strip_prefix(from)?;
            let Some(inside) = inside.to_str() else {
                anyhow::bail!("an attachment has a name that is not text");
            };
            let inside = inside.replace('\\', "/");
            let wanted = folder.join(&inside)?;
            let parent = wanted.parent().unwrap_or_else(|| folder.clone());
            let path =
                NoteFolder::free(repo.guard.root(), &parent, wanted.file_name(), &mut taken)?;
            let target = repo.guard.entry(&path)?;
            repo.writing(&[&path], || {
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                EntryMover::move_entry(entry.path(), &target)
            })?;
            moved.push((had.join(&inside)?.to_string(), path.to_string()));
        }
        Ok(())
    }

    fn newest_first(&self, repo_id: &str) -> Result<Vec<TrashItem>, anyhow::Error> {
        self.purge_old(repo_id, Self::now_ms());
        let mut items: Vec<TrashItem> = self
            .records(repo_id)?
            .into_iter()
            .map(|(_, record)| record.item)
            .collect();
        items.sort_by(|a, b| b.deleted_ms.cmp(&a.deleted_ms).then(a.path.cmp(&b.path)));
        Ok(items)
    }

    fn move_out(&self, repo_id: &str, id: &str) -> Result<String, anyhow::Error> {
        let Some((folder, item)) = self.find(repo_id, id)? else {
            anyhow::bail!("the item is not in the trash");
        };
        let repo = self.open(repo_id)?;
        let original = RepoPath::new(&item.path)?;
        let content = folder.join(Self::CONTENT);
        let names = if content.is_dir() {
            FreeName::folder(original.file_name())
        } else {
            FreeName::file(original.file_name())
        };

        for name in names.candidates() {
            let path = match original.parent() {
                Some(parent) => parent.join(&name)?,
                None => RepoPath::new(&name)?,
            };
            let target = repo.guard.entry(&path)?;
            if target.symlink_metadata().is_ok() {
                continue;
            }
            // Before the entry, so that an item with a file left in it is still in the list.
            let beside = folder.join(Self::BESIDE);
            let mut moved = Vec::new();
            let back = if beside.is_dir() {
                Self::home(&repo, &beside, &original, &path).and_then(|home| {
                    self.restore_beside(&repo, &beside, &home, &original, &mut moved)
                })
            } else {
                Ok(())
            };
            // Also after a failure, so that the files that are back keep their links. A second
            // try finds only the others.
            if content.is_file() && FileSet::is_note(original.as_str()) {
                let links = RestoredLinks::new(repo.guard.root(), &original, &moved);
                if let Err(e) = links.write(&content) {
                    curia::warn!("a restored note keeps its old links", {
                        "repo_id": repo_id,
                        "error": e.to_string(),
                    });
                }
            }
            back?;
            let mut paths: Vec<String> = moved.into_iter().map(|(_, new)| new).collect();
            repo.writing(&[&path], || {
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                EntryMover::move_entry(&content, &target)
            })?;
            paths.push(path.to_string());
            // The entry is back, so a record that cannot go is not a failure.
            if let Err(e) = fs::remove_dir_all(&folder) {
                curia::warn!("a trash record stays", { "repo_id": repo_id, "error": e.to_string() });
            }
            self.events.publish(AppEvent::RepoChanged(RepoChanged {
                repo_id: repo_id.to_string(),
                paths,
                source: ChangeSource::Action,
            }));
            return Ok(path.to_string());
        }
        anyhow::bail!("there is no free name")
    }

    fn record(path: &RepoPath, size: u64) -> TrashRecord {
        let item = TrashItem {
            id: Uuid::new_v4().to_string(),
            path: path.to_string(),
            deleted_ms: Self::now_ms(),
            size,
        };
        TrashRecord {
            age_ms: 0,
            seen_ms: item.deleted_ms,
            item,
        }
    }

    fn find(&self, repo_id: &str, id: &str) -> Result<Option<(PathBuf, TrashItem)>, anyhow::Error> {
        Ok(self
            .records(repo_id)?
            .into_iter()
            .map(|(folder, record)| (folder, record.item))
            .find(|(_, item)| item.id == id))
    }

    // Ages the items by the time since they were last seen, at most 1 day at once, and removes
    // for good those that are older than 30 days. `now_ms` is the time now.
    pub fn purge(&self, repo_id: &str, now_ms: u64) -> Result<(), anyhow::Error> {
        for (folder, mut record) in self.records(repo_id)? {
            let passed = now_ms.saturating_sub(record.seen_ms);
            // A time from a clock that was far ahead is given up, or the item would never age.
            let ahead = record.seen_ms.saturating_sub(now_ms) > Self::DAY_MS;
            if passed >= Self::HOUR_MS || ahead {
                record.age_ms += passed.min(Self::DAY_MS);
                record.seen_ms = now_ms;
                Self::store(&folder, &record)?;
            }
            if record.age_ms > Self::KEEP_MS {
                fs::remove_dir_all(folder)?;
            }
        }
        Ok(())
    }

    fn store(folder: &Path, record: &TrashRecord) -> Result<(), anyhow::Error> {
        AtomicFile::write(
            &folder.join(Self::ITEM),
            &serde_json::to_vec_pretty(record)?,
        )
    }

    // An old item that cannot go now does not stop the delete or the list.
    fn purge_old(&self, repo_id: &str, now_ms: u64) {
        if let Err(e) = self.purge(repo_id, now_ms) {
            curia::warn!("could not empty old trash", { "repo_id": repo_id, "error": e.to_string() });
        }
    }

    fn open(&self, repo_id: &str) -> Result<OpenRepo, anyhow::Error> {
        let guard = PathGuard::new(self.repos.root(repo_id)?)?;
        Ok(OpenRepo::new(repo_id.to_string(), guard, self.repos.disk()))
    }

    // The id must be of a repo in the list, so it cannot name another folder.
    fn folder(&self, repo_id: &str) -> Result<PathBuf, anyhow::Error> {
        self.repos.root(repo_id)?;
        Ok(self.paths.data_dir.join("trash").join(repo_id))
    }

    // The items that hold their entry. A record without one has nothing to give back.
    fn records(&self, repo_id: &str) -> Result<Vec<(PathBuf, TrashRecord)>, anyhow::Error> {
        let folder = self.folder(repo_id)?;
        if !folder.is_dir() {
            return Ok(Vec::new());
        }
        let mut records = Vec::new();
        for entry in fs::read_dir(folder)? {
            let path = entry?.path();
            let Ok(bytes) = fs::read(path.join(Self::ITEM)) else {
                continue;
            };
            let Ok(record) = serde_json::from_slice::<TrashRecord>(&bytes) else {
                continue;
            };
            // A move to another drive that stopped half way left the entry under another name.
            if !path.join(Self::CONTENT).exists() {
                RepoRecovery::restore_moved(&path);
            }
            if path.join(Self::CONTENT).exists() {
                records.push((path, record));
            }
        }
        Ok(records)
    }

    fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_millis() as u64)
    }
}
