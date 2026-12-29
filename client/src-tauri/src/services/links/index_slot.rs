use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use parking_lot::Mutex;
use tauri_plugin_curia::curia;
use tokio::sync::{OwnedRwLockReadGuard, OwnedRwLockWriteGuard, RwLock};

use super::{RepoIndex, Unread};
use crate::services::index_store::IndexStore;

// The index of one repo. A question waits while it is built or takes in changes.
pub struct IndexSlot {
    repo_id: String,
    root: PathBuf,
    // The database of the index.
    file: PathBuf,
    // None when the build failed.
    index: Arc<RwLock<Option<RepoIndex>>>,
    // Paths that changed and are not in the index yet.
    pending: Mutex<Vec<String>>,
    // Something can have changed that no path tells of.
    unsure: AtomicBool,
    // While the search index takes in text.
    filling: AtomicBool,
    // One lock for each large note, held while the note is read outside the index.
    late: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
}

impl IndexSlot {
    pub fn new(repo_id: String, root: PathBuf, file: PathBuf) -> Self {
        Self {
            repo_id,
            root,
            file,
            index: Arc::new(RwLock::new(None)),
            pending: Mutex::new(Vec::new()),
            unsure: AtomicBool::new(false),
            filling: AtomicBool::new(false),
            late: Mutex::new(HashMap::new()),
        }
    }

    // Starts the build on a blocking thread. It must run inside the async runtime. `before` is the
    // slot that this one takes the place of: two cannot use one database.
    pub fn new_shared(
        repo_id: String,
        root: PathBuf,
        file: PathBuf,
        before: Option<Arc<Self>>,
    ) -> Arc<Self> {
        let slot = Arc::new(Self::new(repo_id, root, file));
        // A new lock is free, and it is taken before anyone else can see the slot.
        if let Ok(building) = slot.index.clone().try_write_owned() {
            let slot = slot.clone();
            tokio::task::spawn_blocking(move || {
                slot.build(building, before);
                slot.fill();
            });
        }
        slot
    }

    // Closes the database. No question gets an answer from this slot any more.
    pub fn close(&self) {
        *self.index.blocking_write() = None;
    }

    // Puts the text that waits into the search index, a little at a time beside the questions. It
    // must run inside the async runtime.
    pub(super) fn fill(self: &Arc<Self>) {
        if self.filling.swap(true, Ordering::SeqCst) {
            return;
        }
        let slot = self.clone();
        tokio::spawn(async move {
            loop {
                if slot.fill_step().await {
                    continue;
                }
                slot.filling.store(false, Ordering::SeqCst);
                // A note that came in just before saw that this still ran.
                let index = slot.index.read().await;
                let waits = index.as_ref().is_some_and(|index| index.text_waiting() > 0);
                if !waits || slot.filling.swap(true, Ordering::SeqCst) {
                    break;
                }
            }
        });
    }

    // One part of the text. False when nothing waits. The index is free while the files are read
    // and scanned.
    async fn fill_step(&self) -> bool {
        let step = self
            .index
            .read()
            .await
            .as_ref()
            .and_then(RepoIndex::next_text);
        let Some(mut step) = step else {
            return false;
        };
        let read = tokio::task::spawn_blocking(move || {
            let count = step.read();
            (step, count)
        });
        let Ok((step, count)) = read.await else {
            return false;
        };
        let index = self.index.clone().read_owned().await;
        let taken = tokio::task::spawn_blocking(move || {
            if let Some(index) = index.as_ref() {
                index.count_reads(count);
                index.take_text(step);
            }
        });
        taken.await.is_ok()
    }

    // Reads again, outside the index, the notes that could not be read for a passing reason.
    pub fn retry(self: &Arc<Self>) {
        let held = match self.index.try_read() {
            Ok(index) => index.as_ref().map(RepoIndex::held).unwrap_or_default(),
            Err(_) => return,
        };
        for path in held {
            let lock = self.late.lock().get(&path).cloned();
            if lock.is_none_or(|lock| lock.try_lock().is_ok()) {
                self.clone().read_later(path);
            }
        }
    }

    pub fn root(&self) -> &PathBuf {
        &self.root
    }

    pub fn failed(&self) -> bool {
        self.index
            .try_read()
            .is_ok_and(|index| index.as_ref().is_none_or(RepoIndex::failed))
    }

    pub fn changed(&self, paths: &[String]) {
        self.pending.lock().extend_from_slice(paths);
    }

    // Every file must be looked at before the next answer.
    pub fn doubt(&self) {
        self.unsure.store(true, Ordering::SeqCst);
    }

    pub fn is_behind(&self) -> bool {
        self.unsure.load(Ordering::SeqCst) || !self.pending.lock().is_empty()
    }

    // The index with every change that was reported before this call.
    pub async fn read(
        self: Arc<Self>,
    ) -> Result<OwnedRwLockReadGuard<Option<RepoIndex>, RepoIndex>, anyhow::Error> {
        let guard = loop {
            if self.is_behind() {
                let index = self.index.clone().write_owned().await;
                let slot = self.clone();
                let (index, later) =
                    tokio::task::spawn_blocking(move || slot.catch_up(index)).await?;
                // Before the index is free, so that whoever asks next sees these locks.
                for path in later {
                    self.clone().read_later(path);
                }
                self.fill();
                break index.downgrade();
            }
            let index = self.index.clone().read_owned().await;
            if !self.is_behind() {
                break index;
            }
        };
        OwnedRwLockReadGuard::try_map(guard, Option::as_ref)
            .map_err(|_| anyhow::anyhow!("the notebook could not be read for links and search"))
    }

    // As `read`, after the large note `path` is in, or every large note when `path` is None.
    pub async fn read_with(
        self: Arc<Self>,
        path: Option<&str>,
    ) -> Result<OwnedRwLockReadGuard<Option<RepoIndex>, RepoIndex>, anyhow::Error> {
        loop {
            let index = self.clone().read().await?;
            let busy = self
                .late
                .lock()
                .iter()
                .filter(|(late, _)| path.is_none_or(|path| path == late.as_str()))
                .find(|(_, lock)| lock.try_lock().is_err())
                .map(|(_, lock)| lock.clone());
            let Some(busy) = busy else {
                return Ok(index);
            };
            // The read needs the index to finish, so it is given up while waiting.
            drop(index);
            drop(busy.lock().await);
        }
    }

    // Reads a large note with no lock on the index, then puts it in.
    fn read_later(self: Arc<Self>, path: String) {
        let lock = self.late.lock().entry(path.clone()).or_default().clone();
        let held = lock.clone().try_lock_owned();
        tokio::spawn(async move {
            let _held = match held {
                Ok(held) => held,
                Err(_) => lock.lock_owned().await,
            };
            let (root, name) = (self.root.clone(), path.clone());
            let read =
                tokio::task::spawn_blocking(move || RepoIndex::read_note(&root, &name)).await;
            let note = read.unwrap_or_else(|e| Err(Unread::held(e.to_string())));
            if let Err(unread) = &note {
                curia::warn!("left a note out of the index", {
                    "repo_id": self.repo_id.as_str(),
                    "path": path.as_str(),
                    "error": unread.reason.as_str(),
                });
            }
            if let Some(index) = self.index.write().await.as_mut() {
                index.put(path, note);
            }
            self.fill();
        });
    }

    fn build(
        &self,
        mut index: OwnedRwLockWriteGuard<Option<RepoIndex>>,
        before: Option<Arc<Self>>,
    ) {
        let started = Instant::now();
        if let Some(before) = before {
            let known = before.index.blocking_write().take();
            let is_damaged = known.as_ref().is_some_and(RepoIndex::failed);
            drop(known);
            if is_damaged && let Err(e) = IndexStore::delete(&self.file) {
                self.warn_of("could not delete a damaged index", &e.into());
            }
        }
        let built = RepoIndex::open(&self.root, &self.file).or_else(|e| {
            // Without a place for the database, links and search still work until the app ends.
            self.warn_of("could not use the index on disk", &e);
            RepoIndex::build(&self.root)
        });
        match built {
            Ok(built) => {
                self.warn(&built);
                curia::info!("the index is up to date", {
                    "repo_id": self.repo_id.as_str(),
                    "count": built.notes_read(),
                    "duration_ms": started.elapsed().as_millis() as u64,
                });
                *index = Some(built);
            }
            Err(e) => self.warn_of("could not build the index", &e),
        }
    }

    fn catch_up(
        &self,
        mut index: OwnedRwLockWriteGuard<Option<RepoIndex>>,
    ) -> (OwnedRwLockWriteGuard<Option<RepoIndex>>, Vec<String>) {
        let mut later = Vec::new();
        let unsure = self.unsure.swap(false, Ordering::SeqCst);
        let paths = std::mem::take(&mut *self.pending.lock());
        if let Some(known) = index.as_mut()
            && (unsure || !paths.is_empty())
        {
            let before = known.skipped().len();
            let mut take_in = || {
                if unsure {
                    later = known.refresh()?;
                }
                later.extend(known.apply_small(&paths)?);
                Ok::<_, anyhow::Error>(())
            };
            if let Err(e) = take_in() {
                self.warn_of("could not take changes into the index", &e);
                // The changes are lost, so the next question opens the index again. A failed one
                // stays, to be seen as failed.
                if !known.failed() {
                    *index = None;
                }
                return (index, Vec::new());
            }
            later.sort();
            later.dedup();
            if known.skipped().len() > before {
                self.warn(known);
            }
        }
        (index, later)
    }

    fn warn_of(&self, message: &str, error: &anyhow::Error) {
        curia::warn!(message, {
            "repo_id": self.repo_id.as_str(),
            "error": error.to_string(),
        });
    }

    fn warn(&self, index: &RepoIndex) {
        for (path, reason) in index.skipped() {
            curia::warn!("left a note out of the index", {
                "repo_id": self.repo_id.as_str(),
                "path": path.as_str(),
                "error": reason.reason.as_str(),
            });
        }
    }
}
