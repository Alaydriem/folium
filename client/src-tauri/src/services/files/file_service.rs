use std::ops::Deref;
use std::path::PathBuf;
use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use chrono::Local;
use common::request::{AddFileRequest, MergeRequest, SaveRequest};
use common::response::{MergeOutcome, SaveOutcome};
use common::structs::{
    AppEvent, Attachment, ChangeSource, Document, EntryKind, RepoChanged, RepoPath, TrashItem,
    TreeEntry,
};
use tauri_plugin_curia::curia;
use tokio_util::sync::CancellationToken;

use super::{
    DocumentStore, EntryStore, OpenRepo, PathGuard, ProgramName, RepoWatchers, TreeBuilder,
};
use crate::events::EventBus;
use crate::services::links::RepoIndex;
use crate::services::look::LookFile;
use crate::services::outside::OutsideBoard;
use crate::services::repos::RepoService;
use crate::services::trash::TrashService;

pub struct FileService {
    repos: Arc<RepoService>,
    trash: Arc<TrashService>,
    events: EventBus,
    watchers: Arc<RepoWatchers>,
}

impl FileService {
    pub fn new(
        repos: Arc<RepoService>,
        trash: Arc<TrashService>,
        events: EventBus,
        shutdown: CancellationToken,
    ) -> Self {
        let watchers = RepoWatchers::new(repos.clone(), events.clone(), shutdown);
        Self {
            repos,
            trash,
            events,
            watchers: Arc::new(watchers),
        }
    }

    pub fn new_shared(
        repos: Arc<RepoService>,
        trash: Arc<TrashService>,
        events: EventBus,
        shutdown: CancellationToken,
    ) -> Arc<Self> {
        Arc::new(Self::new(repos, trash, events, shutdown))
    }

    // Watches every repo that is there, and follows the list of repos from then on.
    pub async fn start(&self) {
        let events = self.events.subscribe();
        self.watchers.watch_all().await;
        let watchers = self.watchers.clone();
        tokio::spawn(async move { watchers.follow(events).await });
    }

    pub async fn tree(&self, repo_id: &str) -> Result<Vec<TreeEntry>, anyhow::Error> {
        self.watchers.watch(repo_id).await;
        self.run(repo_id, |repo| TreeBuilder::new(repo.guard).build())
            .await
    }

    // With a folder, the notes of that folder and below it.
    pub async fn count_notes(
        &self,
        repo_id: &str,
        folder: Option<RepoPath>,
    ) -> Result<u32, anyhow::Error> {
        self.watchers.watch(repo_id).await;
        self.run(repo_id, move |repo| {
            TreeBuilder::new(repo.guard).count_notes(folder.as_ref())
        })
        .await
    }

    // As `save` and `merge`, also for an outside place.
    pub async fn open(&self, repo_id: &str, path: RepoPath) -> Result<Document, anyhow::Error> {
        self.run_in_place(repo_id, move |repo| {
            Self::refuse_outside_other(&repo, &path)?;
            DocumentStore::new(repo).open(&path)
        })
        .await
    }

    // As `open`, with no limit of size. Not for the page.
    pub(crate) async fn open_whole(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<Document, anyhow::Error> {
        self.run(repo_id, move |repo| {
            DocumentStore::new(repo).open_whole(&path)
        })
        .await
    }

    pub async fn save(
        &self,
        repo_id: &str,
        request: SaveRequest,
    ) -> Result<SaveOutcome, anyhow::Error> {
        let path = request.path.to_string();
        let (outcome, wrote) = self
            .write_in_place(repo_id, move |repo| {
                Self::refuse_outside_other(&repo, &request.path)?;
                DocumentStore::new(repo).save(&request)
            })
            .await?;
        if wrote {
            self.publish(repo_id, vec![path], ChangeSource::Saved);
        }
        Ok(outcome)
    }

    pub async fn merge(
        &self,
        repo_id: &str,
        request: MergeRequest,
    ) -> Result<MergeOutcome, anyhow::Error> {
        let path = request.path.to_string();
        let (outcome, wrote, taken_in) = self
            .write_in_place(repo_id, move |repo| {
                Self::refuse_outside_other(&repo, &request.path)?;
                // Before the write, which puts the file into the snapshot.
                let changed = repo.changed_by_another(&request.path);
                let (outcome, wrote) = DocumentStore::new(repo).merge(&request)?;
                // With a conflict the note keeps only the typed text.
                let taken_in = changed && wrote && outcome.kept_beside.is_none();
                Ok((outcome, wrote, taken_in))
            })
            .await?;
        // The watcher will not see this change any more, and it must come before the save.
        if taken_in {
            self.publish(repo_id, vec![path.clone()], ChangeSource::Outside);
        }
        let mut paths: Vec<String> = wrote.then_some(path).into_iter().collect();
        paths.extend(outcome.kept_beside.clone());
        if !paths.is_empty() {
            self.publish(repo_id, paths, ChangeSource::Saved);
        }
        Ok(outcome)
    }

    pub async fn create(
        &self,
        repo_id: &str,
        folder: Option<RepoPath>,
        name: String,
    ) -> Result<Document, anyhow::Error> {
        self.new_note(repo_id, folder, name, String::new()).await
    }

    pub async fn create_folder(
        &self,
        repo_id: &str,
        folder: Option<RepoPath>,
        name: String,
    ) -> Result<String, anyhow::Error> {
        let path = self
            .write(repo_id, move |repo| {
                EntryStore::new(repo).create_folder(folder.as_ref(), &name)
            })
            .await?
            .to_string();
        self.acted(repo_id, vec![path.clone()]);
        Ok(path)
    }

    pub async fn add_folder(
        &self,
        repo_id: &str,
        folder: Option<RepoPath>,
        name: String,
    ) -> Result<String, anyhow::Error> {
        let path = self
            .write(repo_id, move |repo| {
                EntryStore::new(repo).add_folder(folder.as_ref(), &name)
            })
            .await?
            .to_string();
        self.acted(repo_id, vec![path.clone()]);
        Ok(path)
    }

    // A new note in the inbox folder, named by date and time.
    pub async fn create_idea(
        &self,
        repo_id: &str,
        text: String,
    ) -> Result<Document, anyhow::Error> {
        let inbox = self.repos.get(repo_id).await?.settings.inbox_folder;
        let folder = RepoPath::new(&inbox)?;
        let name = Local::now().format("%Y-%m-%d %H.%M.%S").to_string();
        self.new_note(repo_id, Some(folder), name, text).await
    }

    // The new name must pass `RepoPath::check_portable`. `index` knows the links of the repo. It
    // is asked while the repo is held for the write, so nothing is written between the answer and
    // the new file.
    pub async fn add_attachment<I>(
        &self,
        repo_id: &str,
        note_path: RepoPath,
        name: String,
        data_base64: String,
        index: impl Future<Output = Option<I>>,
    ) -> Result<Attachment, anyhow::Error>
    where
        I: Deref<Target = RepoIndex> + Send + 'static,
    {
        let held = self.repos.write_lock(repo_id).lock_owned().await;
        let index = index.await;
        let attachment = self
            .run(repo_id, move |repo| {
                let _held = held;
                let bytes = STANDARD.decode(data_base64)?;
                EntryStore::new(repo).add_attachment(&note_path, &name, &bytes, index.as_deref())
            })
            .await?;
        self.acted(repo_id, vec![attachment.path.clone()]);
        Ok(attachment)
    }

    // Gives the path of the new file. A name that is in use gets a number.
    pub async fn add_file(
        &self,
        repo_id: &str,
        request: AddFileRequest,
    ) -> Result<String, anyhow::Error> {
        let path = self
            .write(repo_id, move |repo| {
                let bytes = STANDARD.decode(&request.data_base64)?;
                EntryStore::new(repo).add_file(&request, &bytes)
            })
            .await?
            .to_string();
        self.acted(repo_id, vec![path.clone()]);
        Ok(path)
    }

    // The new name must pass `RepoPath::check_portable`.
    pub async fn rename(
        &self,
        repo_id: &str,
        from: RepoPath,
        to: RepoPath,
    ) -> Result<(), anyhow::Error> {
        if from == to {
            return Ok(());
        }
        let paths = vec![from.to_string(), to.to_string()];
        self.write(repo_id, move |repo| {
            EntryStore::new(repo).rename(&from, &to)
        })
        .await?;
        self.acted(repo_id, paths);
        Ok(())
    }

    pub async fn duplicate(&self, repo_id: &str, path: RepoPath) -> Result<String, anyhow::Error> {
        let copy = self
            .write(repo_id, move |repo| EntryStore::new(repo).duplicate(&path))
            .await?
            .to_string();
        self.acted(repo_id, vec![copy.clone()]);
        Ok(copy)
    }

    pub async fn delete(&self, repo_id: &str, path: RepoPath) -> Result<TrashItem, anyhow::Error> {
        self.delete_with(repo_id, path, Vec::new()).await
    }

    // As `delete`. `beside` are the attachments of a note that go into the trash with it.
    pub async fn delete_with(
        &self,
        repo_id: &str,
        path: RepoPath,
        beside: Vec<RepoPath>,
    ) -> Result<TrashItem, anyhow::Error> {
        let mut paths: Vec<String> = beside.iter().map(RepoPath::to_string).collect();
        let mut gone = beside.clone();
        gone.push(path.clone());
        let item = self.trash.add_with(repo_id, path, beside).await?;
        paths.push(item.path.clone());
        let cleared = self
            .write(repo_id, move |repo| LookFile::new(repo).deleted(&gone))
            .await;
        match cleared {
            Ok(true) => paths.push(LookFile::PATH.to_string()),
            Ok(false) => {}
            // The entry is in the trash, so a look that stays is not a failure.
            Err(e) => {
                curia::warn!("the look of a deleted entry stays", {
                    "repo_id": repo_id,
                    "error": e.to_string(),
                });
            }
        }
        self.acted(repo_id, paths);
        Ok(item)
    }

    // The path on disk. It refuses a link that leaves the repo.
    pub async fn absolute(&self, repo_id: &str, path: RepoPath) -> Result<PathBuf, anyhow::Error> {
        self.run(repo_id, move |repo| repo.guard.entry(&path)).await
    }

    // The path to give to another program. Only a page, a picture or a PDF: a synced repo can
    // hold a program or a shortcut, and that must never run.
    pub async fn external_path(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<PathBuf, anyhow::Error> {
        self.run(repo_id, move |repo| {
            let file = repo.guard.target(&path)?;
            let kind = file
                .file_name()
                .map(|name| TreeBuilder::kind(&name.to_string_lossy()));
            let allowed = matches!(
                kind,
                Some(EntryKind::Artifact | EntryKind::Image | EntryKind::Pdf)
            );
            if !allowed || !file.is_file() {
                anyhow::bail!("Folium opens only pages, pictures and PDF files in another app");
            }
            Ok(file)
        })
        .await
    }

    // The path to give to a program that the person picks. None for a program or a shortcut,
    // which is never given to one. Also for an outside place.
    pub async fn chosen_path(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<Option<PathBuf>, anyhow::Error> {
        self.run_in_place(repo_id, move |repo| {
            // The name of the file itself, so a link with another name hides nothing.
            let file = repo.guard.target(&path)?;
            let program = file
                .file_name()
                .is_none_or(|name| ProgramName::is_one(&name.to_string_lossy()));
            if program {
                return Ok(None);
            }
            if !file.is_file() {
                anyhow::bail!("Folium gives no folder to another app");
            }
            Ok(Some(file))
        })
        .await
    }

    // For the sync: call it after writing `paths`, while still holding the write lock of the repo.
    // The watcher then stays silent about them.
    pub fn announce_sync(&self, repo_id: &str, paths: Vec<String>) {
        if let Ok(guard) = self.repos.root(repo_id).and_then(PathGuard::new) {
            let written: Vec<RepoPath> = paths
                .iter()
                .filter_map(|path| RepoPath::new(path).ok())
                .collect();
            OpenRepo::new(repo_id.to_string(), guard, self.repos.disk())
                .take_in(&written.iter().collect::<Vec<_>>());
        }
        self.publish(repo_id, paths, ChangeSource::Sync);
    }

    async fn new_note(
        &self,
        repo_id: &str,
        folder: Option<RepoPath>,
        name: String,
        text: String,
    ) -> Result<Document, anyhow::Error> {
        let document = self
            .write(repo_id, move |repo| {
                let id = repo.id.clone();
                let disk = repo.disk.clone();
                let root = repo.guard.root().to_path_buf();
                let path = EntryStore::new(repo).create_note(folder.as_ref(), &name, &text)?;
                let repo = OpenRepo::new(id, PathGuard::new(root)?, disk);
                DocumentStore::new(repo).open(&path)
            })
            .await?;
        self.acted(repo_id, vec![document.path.clone()]);
        Ok(document)
    }

    fn acted(&self, repo_id: &str, paths: Vec<String>) {
        self.publish(repo_id, paths, ChangeSource::Action);
    }

    // Outside a notebook only a Markdown file is opened or written, also through a link.
    fn refuse_outside_other(repo: &OpenRepo, path: &RepoPath) -> Result<(), anyhow::Error> {
        if !OutsideBoard::is_outside(&repo.id) {
            return Ok(());
        }
        let is_note = |name: &str| TreeBuilder::kind(name) == EntryKind::Note;
        let target = repo.guard.target(path)?;
        let real = target.file_name().and_then(|name| name.to_str());
        if !is_note(path.file_name()) || !real.is_some_and(is_note) {
            anyhow::bail!("Folium opens only Markdown files outside a notebook");
        }
        Ok(())
    }

    fn publish(&self, repo_id: &str, paths: Vec<String>, source: ChangeSource) {
        // An outside place is in no list, so nothing may hear of it as a notebook.
        if OutsideBoard::is_outside(repo_id) {
            return;
        }
        self.events.publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: repo_id.to_string(),
            paths,
            source,
        }));
    }

    // Like `run`, for work that writes: it holds the write lock of the repo until the work ends,
    // also when the caller stops waiting.
    async fn write<T: Send + 'static>(
        &self,
        repo_id: &str,
        action: impl FnOnce(OpenRepo) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let held = self.repos.write_lock(repo_id).lock_owned().await;
        self.run(repo_id, move |repo| {
            let _held = held;
            action(repo)
        })
        .await
    }

    // As `write`, also for an outside place.
    async fn write_in_place<T: Send + 'static>(
        &self,
        repo_id: &str,
        action: impl FnOnce(OpenRepo) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let held = self.repos.write_lock(repo_id).lock_owned().await;
        self.run_in_place(repo_id, move |repo| {
            let _held = held;
            action(repo)
        })
        .await
    }

    async fn run<T: Send + 'static>(
        &self,
        repo_id: &str,
        action: impl FnOnce(OpenRepo) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let root = self.repos.root(repo_id)?;
        self.run_below(move || Ok(root), repo_id, action).await
    }

    // As `run`, also for an outside place.
    async fn run_in_place<T: Send + 'static>(
        &self,
        repo_id: &str,
        action: impl FnOnce(OpenRepo) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let repos = self.repos.clone();
        let id = repo_id.to_string();
        self.run_below(move || repos.place(&id), repo_id, action)
            .await
    }

    // Disk work runs on a blocking thread, because a held file makes it wait.
    async fn run_below<T: Send + 'static>(
        &self,
        root: impl FnOnce() -> Result<PathBuf, anyhow::Error> + Send + 'static,
        repo_id: &str,
        action: impl FnOnce(OpenRepo) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let disk = self.repos.disk();
        let id = repo_id.to_string();
        tokio::task::spawn_blocking(move || {
            action(OpenRepo::new(id, PathGuard::new(root()?)?, disk))
        })
        .await?
    }
}
