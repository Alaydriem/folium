use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use common::structs::sync::backend::OutsideChange;
use common::structs::{
    AppEvent, ChangeSource, EntryKind, NoteChange, NoteMarked, RepoChanged, RepoPath,
};
use parking_lot::Mutex;
use tauri::async_runtime::JoinHandle;
use tauri_plugin_curia::curia;
use tokio::sync::broadcast::{Receiver, error::RecvError};
use tokio::sync::{mpsc, oneshot};
use tokio::time::timeout;
use tokio_util::sync::CancellationToken;

use super::read_row::ReadRow;
use super::read_store::ReadStore;
use crate::events::EventBus;
use crate::services::files::{FileRetry, PathGuard, Snapshot, TreeBuilder};
use crate::services::index_store::{IndexStore, NoteStamp};
use crate::services::outside::OutsideBoard;
use crate::services::repos::RepoService;

// For each note: the text that was last read, and whether another program changed it since. Its
// own lock is the only one it takes, so a caller may hold the write lock of a repo.
pub struct ReadNotes {
    repos: Arc<RepoService>,
    events: EventBus,
    shutdown: CancellationToken,
    file: PathBuf,
    // None until it is needed, and again after it was found damaged.
    store: Arc<Mutex<Option<ReadStore>>>,
    // The task that follows the changes.
    listener: Mutex<Option<JoinHandle<()>>>,
    // How the listener is asked whether it heard them all.
    asks: OnceLock<mpsc::Sender<oneshot::Sender<()>>>,
}

impl ReadNotes {
    const FILE: &'static str = "read_notes.sqlite";
    // A larger note gets no copy and no mark.
    pub(crate) const LIMIT: u64 = 1024 * 1024;
    // How long the end of a run waits for the changes to be heard.
    const WAIT: Duration = Duration::from_secs(2);

    pub fn new(
        repos: Arc<RepoService>,
        events: EventBus,
        data_dir: PathBuf,
        shutdown: CancellationToken,
    ) -> Self {
        Self {
            repos,
            events,
            shutdown,
            file: data_dir.join(Self::FILE),
            store: Arc::default(),
            listener: Mutex::default(),
            asks: OnceLock::new(),
        }
    }

    pub fn new_shared(
        repos: Arc<RepoService>,
        events: EventBus,
        data_dir: PathBuf,
        shutdown: CancellationToken,
    ) -> Arc<Self> {
        Arc::new(Self::new(repos, events, data_dir, shutdown))
    }

    // Follows the changes from now on, also in a run with no window. It can be called outside the
    // async runtime.
    pub fn listen(self: &Arc<Self>) {
        let events = self.events.subscribe();
        let (ask, asked) = mpsc::channel(4);
        // Only the first call starts a listener.
        if self.asks.set(ask).is_err() {
            return;
        }
        let task = tauri::async_runtime::spawn(self.clone().follow(events, asked));
        *self.listener.lock() = Some(task);
    }

    // Waits until all that was published before this call is taken in. It does not wait long.
    pub async fn settle(&self) {
        let Some(ask) = self.asks.get() else {
            return;
        };
        let heard = async {
            let (done, answer) = oneshot::channel();
            if ask.send(done).await.is_ok() {
                // An error means that the listener ended, so nothing more is to come.
                let _ = answer.await;
            }
        };
        if timeout(Self::WAIT, heard).await.is_err() {
            curia::warn!("the read notes did not hear all changes in time");
        }
    }

    // Waits for the listener, which ends after the shutdown signal. It does not wait long.
    pub async fn stop(&self) {
        let Some(task) = self.listener.lock().take() else {
            return;
        };
        if timeout(Self::WAIT, task).await.is_err() {
            curia::warn!("the read notes were still at work at the end");
        }
    }

    // Finds what changed while Folium was closed.
    pub async fn start(&self) {
        let Ok(repos) = self.repos.list().await else {
            curia::warn!("could not list the repos for the read notes");
            return;
        };
        for repo in &repos {
            self.look_over(&repo.id).await;
        }
        let listed: Vec<String> = repos.into_iter().map(|repo| repo.id).collect();
        self.work("", move |store| {
            for repo in store.notebooks()? {
                if !listed.contains(&repo) {
                    store.forget(&repo)?;
                }
            }
            Ok(())
        })
        .await;
    }

    pub async fn heard(&self, event: &AppEvent) {
        match event {
            AppEvent::RepoChanged(changed) => self.changed(changed).await,
            AppEvent::RepoAdded { repo_id } => self.look_over(repo_id).await,
            AppEvent::RepoRemoved { repo_id } => {
                let repo = repo_id.clone();
                self.work(repo_id, move |store| store.forget(&repo)).await;
            }
            _ => {}
        }
    }

    // Also makes the first copy of a note. None when there is no mark.
    pub async fn opened(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<Option<NoteChange>, anyhow::Error> {
        let Some(root) = self.notebook_of(repo_id, &path)? else {
            return Ok(None);
        };
        let repo = repo_id.to_string();
        let found = self.work(repo_id, move |store| {
            let Some((stamp, text)) = Self::read(&root, &path) else {
                return Ok(None);
            };
            let mut row = store.row(&repo, path.as_str())?.unwrap_or_default();
            // A stamp that is there stays, so a change that is not heard yet is still seen.
            row.stamp.get_or_insert((stamp.size, stamp.modified));
            let change = match (&row.copy, &text) {
                (Some(copy), Some(text)) => row
                    .flagged_ms
                    .filter(|_| copy != text)
                    .map(|at_ms| NoteChange { at_ms }),
                _ => {
                    row.copy = text;
                    row.flagged_ms = None;
                    None
                }
            };
            store.put(&repo, path.as_str(), &row)?;
            Ok(change)
        });
        Ok(found.await.flatten())
    }

    // The note was read as it is now.
    pub async fn left(&self, repo_id: &str, path: RepoPath) {
        let Ok(Some(root)) = self.notebook_of(repo_id, &path) else {
            return;
        };
        let repo = repo_id.to_string();
        self.work(repo_id, move |store| {
            let Some((stamp, text)) = Self::read(&root, &path) else {
                return Ok(());
            };
            let mut row = store.row(&repo, path.as_str())?.unwrap_or_default();
            row.stamp.get_or_insert((stamp.size, stamp.modified));
            row.copy = text;
            row.flagged_ms = None;
            store.put(&repo, path.as_str(), &row)
        })
        .await;
    }

    // The text of the note as it was last read.
    pub async fn text(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<Option<Vec<u8>>, anyhow::Error> {
        let repo = repo_id.to_string();
        let found = self.work(repo_id, move |store| {
            Ok(store.row(&repo, path.as_str())?.and_then(|row| row.copy))
        });
        Ok(found.await.flatten())
    }

    // A file or a folder was renamed or moved in Folium.
    pub async fn moved(&self, repo_id: &str, from: &RepoPath, to: &RepoPath) {
        let Ok(root) = self.repos.root(repo_id) else {
            return;
        };
        let (repo, from, to) = (repo_id.to_string(), from.clone(), to.clone());
        self.work(repo_id, move |store| {
            for path in store.moved(&repo, from.as_str(), to.as_str())? {
                Self::look(store, &repo, &root, &path, ChangeSource::Action)?;
            }
            Ok(())
        })
        .await;
    }

    // The files that another program changed and that no commit has named yet.
    pub async fn uncommitted(&self, repo_id: &str) -> Vec<String> {
        let repo = repo_id.to_string();
        self.work(repo_id, move |store| store.unsent(&repo))
            .await
            .unwrap_or_default()
    }

    pub async fn committed(&self, repo_id: &str, paths: &[String]) {
        let (repo, paths) = (repo_id.to_string(), paths.to_vec());
        self.work(repo_id, move |store| {
            for path in &paths {
                if let Some(mut row) = store.row(&repo, path)? {
                    row.unsent = false;
                    store.put(&repo, path, &row)?;
                }
            }
            Ok(())
        })
        .await;
    }

    // The change of another program is in the file again, so the next commit names it.
    pub async fn name_again(&self, repo_id: &str, path: &RepoPath) {
        let (repo, path) = (repo_id.to_string(), path.clone());
        self.work(repo_id, move |store| {
            if let Some(mut row) = store.row(&repo, path.as_str())? {
                row.unsent = true;
                store.put(&repo, path.as_str(), &row)?;
            }
            Ok(())
        })
        .await;
    }

    // Files that another device says another program changed, with the time of the commit. Call
    // it before the event of the sync, which would else replace the copies.
    pub async fn arrived(&self, repo_id: &str, changes: &[OutsideChange]) {
        let Ok(root) = self.repos.root(repo_id) else {
            return;
        };
        let repo = repo_id.to_string();
        let changes = changes.to_vec();
        let marked = self.work(repo_id, move |store| {
            let mut marked = Vec::new();
            for change in changes {
                let path = change.path.as_str();
                let Some(mut row) = store.row(&repo, path)? else {
                    continue;
                };
                let text = Self::read(&root, &change.path).and_then(|(_, text)| text);
                if row.copy.is_none() || text.is_none() || row.copy == text {
                    continue;
                }
                let new = row.flagged_ms.is_none();
                // Words that were typed on another device before the other program wrote are
                // not its change. A note with a mark keeps the text that was read.
                if new
                    && let Some(before) = change.before_text
                    && before.len() as u64 <= Self::LIMIT
                {
                    row.copy = Some(before);
                }
                if row.copy != text {
                    row.flagged_ms = row.flagged_ms.max(Some(change.at_ms));
                    if new {
                        marked.push(path.to_string());
                    }
                }
                store.put(&repo, path, &row)?;
            }
            Ok(marked)
        });
        self.tell(repo_id, marked.await);
    }

    async fn follow(
        self: Arc<Self>,
        mut events: Receiver<AppEvent>,
        mut asked: mpsc::Receiver<oneshot::Sender<()>>,
    ) {
        loop {
            let event = tokio::select! {
                // What was published before the end is still taken in.
                biased;
                event = events.recv() => event,
                // Only when no event waits.
                Some(done) = asked.recv() => {
                    let _ = done.send(());
                    continue;
                }
                () = self.shutdown.cancelled() => break,
            };
            match event {
                Ok(event) => self.heard(&event).await,
                Err(RecvError::Lagged(_)) => {
                    curia::warn!("changes were lost for the read notes");
                }
                Err(RecvError::Closed) => break,
            }
        }
    }

    async fn changed(&self, changed: &RepoChanged) {
        // An outside place is in no list.
        let Ok(root) = self.repos.root(&changed.repo_id) else {
            return;
        };
        let (repo, paths, source) = (
            changed.repo_id.clone(),
            changed.paths.clone(),
            changed.source,
        );
        let marked = self.work(&changed.repo_id, move |store| {
            let mut marked = Vec::new();
            // A folder that is gone, as a drive can be, is not a delete of every file.
            if !root.is_dir() {
                return Ok(marked);
            }
            for path in &paths {
                if Self::look(store, &repo, &root, path, source)? {
                    marked.push(path.clone());
                }
            }
            Ok(marked)
        });
        self.tell(&changed.repo_id, marked.await);
    }

    // After the store has the flags, so that who asks now finds them.
    fn tell(&self, repo_id: &str, marked: Option<Vec<String>>) {
        // One event for all of them: one for each could push other events out of the bus.
        let paths = marked.unwrap_or_default();
        if !paths.is_empty() {
            self.events.publish(AppEvent::NoteMarked(NoteMarked {
                repo_id: repo_id.to_string(),
                paths,
            }));
        }
    }

    // Compares the notes of a notebook with the kept stamps. The first time marks nothing.
    async fn look_over(&self, repo_id: &str) {
        let Ok(root) = self.repos.root(repo_id) else {
            return;
        };
        let repo = repo_id.to_string();
        let marked = self.work(repo_id, move |store| {
            let mut marked = Vec::new();
            if !root.is_dir() {
                return Ok(marked);
            }
            let snapshot = Snapshot::take(&root);
            let notes = snapshot.stamps().filter(|(path, _)| Self::is_note(path));
            if store.knows(&repo)? {
                // Read together, with no text, so that only a note that differs costs more.
                let stamps = store.stamps(&repo)?;
                for (path, stamp) in notes {
                    let kept = stamps.get(path);
                    if kept.is_some() && kept.copied() == NoteStamp::kept(stamp) {
                        continue;
                    }
                    if Self::look(store, &repo, &root, path, ChangeSource::Outside)? {
                        marked.push(path.to_string());
                    }
                }
                Self::drop_gone(store, &repo, &root, &snapshot)?;
            } else {
                store.together(|store| {
                    for (path, stamp) in notes {
                        // No stamp for a folder that has the name of a note.
                        let Some(stamp) = NoteStamp::kept(stamp) else {
                            continue;
                        };
                        let mut row = store.row(&repo, path)?.unwrap_or_default();
                        row.stamp = Some(stamp);
                        store.put(&repo, path, &row)?;
                    }
                    Self::drop_gone(store, &repo, &root, &snapshot)?;
                    store.know(&repo)
                })?;
            }
            Ok(marked)
        });
        self.tell(repo_id, marked.await);
    }

    // Drops the rows of the files that are gone.
    fn drop_gone(
        store: &mut ReadStore,
        repo: &str,
        root: &Path,
        snapshot: &Snapshot,
    ) -> Result<(), rusqlite::Error> {
        for path in store.paths(repo)? {
            let seen = RepoPath::new(&path).is_ok_and(|path| snapshot.stamp(&path).is_some());
            if !seen && Self::is_gone(&root.join(&path)) {
                store.remove(repo, &path)?;
            }
        }
        Ok(())
    }

    // Takes in the state of one entry, changed by `source`. True when a note got a mark.
    fn look(
        store: &mut ReadStore,
        repo: &str,
        root: &Path,
        path: &str,
        source: ChangeSource,
    ) -> Result<bool, rusqlite::Error> {
        let Ok(path) = RepoPath::new(path) else {
            return Ok(false);
        };
        let full = path.to_path(root);
        if Self::is_gone(&full) {
            store.remove(repo, path.as_str())?;
            return Ok(false);
        }
        let outside = source == ChangeSource::Outside;
        if full.is_dir() {
            // The watcher names each file by itself; Folium names only the folder.
            if !outside {
                for below in Snapshot::take(&full).paths() {
                    if full.join(below).is_file() {
                        let below = format!("{path}/{below}");
                        Self::look(store, repo, root, &below, source)?;
                    }
                }
            }
            return Ok(false);
        }
        if !Self::is_note(path.as_str()) {
            if outside {
                let row = ReadRow {
                    unsent: true,
                    ..ReadRow::default()
                };
                store.put(repo, path.as_str(), &row)?;
            }
            return Ok(false);
        }
        let mut row = store.row(repo, path.as_str())?.unwrap_or_default();
        // The stamp first, so that a note that did not change is not read.
        if outside
            && let Some(stamp) = Self::stamp(root, &path)
            && row.stamp == Some((stamp.size, stamp.modified))
        {
            return Ok(false);
        }
        let Some((stamp, text)) = Self::read(root, &path) else {
            return Ok(false);
        };
        let was_marked = row.flagged_ms.is_some();
        row.stamp = Some((stamp.size, stamp.modified));
        let same = row.copy.is_some() && row.copy == text;
        if text.is_none() || same {
            row.flagged_ms = None;
        }
        if text.is_none() {
            row.copy = None;
        } else if !same && row.copy.is_some() {
            if outside {
                // The time of the file, which is right also for a change made while closed.
                let at_ms = (stamp.modified / 1_000_000).max(0) as u64;
                row.flagged_ms = row.flagged_ms.max(Some(at_ms));
            } else if row.flagged_ms.is_none() {
                row.copy = text;
            }
        }
        row.unsent |= outside && !same;
        store.put(repo, path.as_str(), &row)?;
        Ok(!was_marked && row.flagged_ms.is_some())
    }

    // The file of a note, also through a link that stays in the notebook.
    fn file_of(root: &Path, path: &RepoPath) -> Option<PathBuf> {
        PathGuard::new(root.to_path_buf()).ok()?.target(path).ok()
    }

    fn stamp(root: &Path, path: &RepoPath) -> Option<NoteStamp> {
        NoteStamp::of(&Self::file_of(root, path)?).ok()
    }

    // The stamp and the text of a note. No text for a note over the limit. None when it cannot be
    // read now, so that it is looked at again.
    fn read(root: &Path, path: &RepoPath) -> Option<(NoteStamp, Option<Vec<u8>>)> {
        let file = Self::file_of(root, path)?;
        let stamp = NoteStamp::of(&file).ok()?;
        if stamp.size > Self::LIMIT {
            return file.is_file().then_some((stamp, None));
        }
        let text = FileRetry::read(&file).ok()?;
        Some((stamp, Some(text)))
    }

    // None for a file that gets no copy: not a note, or outside a notebook.
    fn notebook_of(
        &self,
        repo_id: &str,
        path: &RepoPath,
    ) -> Result<Option<PathBuf>, anyhow::Error> {
        if OutsideBoard::is_outside(repo_id) || !Self::is_note(path.as_str()) {
            return Ok(None);
        }
        self.repos.root(repo_id).map(Some)
    }

    pub(crate) fn is_note(path: &str) -> bool {
        let name = path.rsplit('/').next().unwrap_or(path);
        TreeBuilder::kind(name) == EntryKind::Note
    }

    fn is_gone(file: &Path) -> bool {
        matches!(file.symlink_metadata(), Err(e) if e.kind() == io::ErrorKind::NotFound)
    }

    // Work on the disk and the store, on a blocking thread. An error of the store gives None and
    // stops nothing else.
    async fn work<T: Send + 'static>(
        &self,
        repo_id: &str,
        action: impl FnOnce(&mut ReadStore) -> Result<T, rusqlite::Error> + Send + 'static,
    ) -> Option<T> {
        let (store, file, repo) = (self.store.clone(), self.file.clone(), repo_id.to_string());
        let done = tokio::task::spawn_blocking(move || {
            let mut held = store.lock();
            if held.is_none() {
                match ReadStore::open(&file) {
                    Ok(opened) => *held = Some(opened),
                    Err(_) => {
                        curia::warn!("the read notes cannot be opened", { "repo_id": repo.as_str() });
                    }
                }
            }
            let result = action(held.as_mut()?);
            match result {
                Ok(value) => Some(value),
                Err(e) => {
                    curia::warn!("the read notes could not be used", { "repo_id": repo.as_str() });
                    if ReadStore::is_damage(&e) {
                        *held = None;
                        // The next use makes it again.
                        let _ = IndexStore::delete(&file);
                    }
                    None
                }
            }
        })
        .await;
        done.unwrap_or_else(|_| {
            curia::warn!("work on the read notes broke off", { "repo_id": repo_id });
            None
        })
    }
}
