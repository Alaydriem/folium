use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use common::structs::AppEvent;
use parking_lot::Mutex;
use tauri_plugin_curia::curia;
use tokio::sync::OwnedRwLockReadGuard;
use tokio::sync::broadcast::{Receiver, error::TryRecvError};

use super::{IndexSlot, RepoIndex};
use crate::events::EventBus;
use crate::services::index_store::IndexFolder;
use crate::services::repos::RepoService;

// The index of each repo, and the events that keep them current. Every question first takes in the
// events that wait, so it sees each write that finished before it.
pub struct IndexKeeper {
    repos: Arc<RepoService>,
    folder: Arc<IndexFolder>,
    events: Mutex<Receiver<AppEvent>>,
    slots: Mutex<HashMap<String, Arc<IndexSlot>>>,
}

type IndexRead = Result<OwnedRwLockReadGuard<Option<RepoIndex>, RepoIndex>, anyhow::Error>;

impl IndexKeeper {
    const TRIES: u32 = 2;

    pub fn new(repos: Arc<RepoService>, events: &EventBus) -> Self {
        Self {
            folder: IndexFolder::new_shared(repos.clone()),
            repos,
            events: Mutex::new(events.subscribe()),
            slots: Mutex::new(HashMap::new()),
        }
    }

    pub fn new_shared(repos: Arc<RepoService>, events: &EventBus) -> Arc<Self> {
        Arc::new(Self::new(repos, events))
    }

    // Waits while the index is built.
    pub async fn index(&self, repo_id: &str) -> IndexRead {
        self.sound(repo_id, |slot| slot.read()).await
    }

    // As `index`, once the note `path` is up to date, or every note when `path` is None.
    pub async fn index_with(&self, repo_id: &str, path: Option<&str>) -> IndexRead {
        self.sound(repo_id, |slot| slot.read_with(path)).await
    }

    // The answer to a question, on a blocking thread. It waits for the note `path` as `index_with`
    // does, and for no large note when there is none. When the database fails under the question,
    // the index is made again and the question is asked once more.
    pub async fn ask<T: Send + 'static>(
        &self,
        repo_id: &str,
        path: Option<&str>,
        question: impl Fn(&RepoIndex) -> T + Send + Sync + 'static,
    ) -> Result<T, anyhow::Error> {
        let question = Arc::new(question);
        for _ in 0..Self::TRIES {
            let index = match path {
                Some(path) => self.index_with(repo_id, Some(path)).await?,
                None => self.index(repo_id).await?,
            };
            let question = question.clone();
            let (answer, failed, waits) = tokio::task::spawn_blocking(move || {
                let answer = question(&index);
                (answer, index.failed(), index.text_waiting() > 0)
            })
            .await?;
            if !failed {
                // A search database that failed under the question was made again, and is empty.
                if waits && let Ok(slot) = self.slot(repo_id) {
                    slot.fill();
                }
                return Ok(answer);
            }
        }
        anyhow::bail!("the index of the notebook cannot be used")
    }

    // Reads the index of the slot, and once more from a new slot when the database failed.
    async fn sound<F>(&self, repo_id: &str, read: impl Fn(Arc<IndexSlot>) -> F) -> IndexRead
    where
        F: Future<Output = IndexRead>,
    {
        let mut last = anyhow::anyhow!("the index of the notebook cannot be used");
        for _ in 0..Self::TRIES {
            self.catch_up();
            let slot = self.slot(repo_id)?;
            slot.retry();
            match read(slot).await {
                Ok(index) if !index.failed() => return Ok(index),
                Ok(_) => {}
                // Another question can have closed a failed index under this one.
                Err(e) => last = e,
            }
        }
        Err(last)
    }

    pub async fn build_all(&self) {
        self.folder.sweep().await;
        match self.repos.list().await {
            Ok(repos) => {
                for repo in repos.iter().filter(|repo| !repo.missing) {
                    if let Err(e) = self.slot(&repo.id) {
                        curia::warn!("could not build the index", {
                            "repo_id": repo.id.as_str(),
                            "error": e.to_string(),
                        });
                    }
                }
            }
            Err(e) => {
                curia::warn!("could not list the repos to index", { "error": e.to_string() });
            }
        }
    }

    // Takes in the events that wait, and reads the changed files without waiting for a question.
    pub fn refresh(&self) {
        self.catch_up();
        let slots = self.slots.lock();
        for slot in slots.values().filter(|slot| slot.is_behind()) {
            let slot = slot.clone();
            tokio::spawn(async move {
                // A failed build is logged where it fails.
                let _ = slot.read().await;
            });
        }
    }

    fn catch_up(&self) {
        let mut events = self.events.lock();
        let mut removed = false;
        let mut closing = Vec::new();
        loop {
            match events.try_recv() {
                Ok(AppEvent::RepoChanged(change)) => {
                    if let Some(slot) = self.slots.lock().get(&change.repo_id) {
                        slot.changed(&change.paths);
                    }
                }
                Ok(AppEvent::RepoAdded { repo_id } | AppEvent::RepoUpdated { repo_id }) => {
                    // A repo whose folder is not there is built when it is asked for.
                    let _ = self.slot(&repo_id);
                }
                Ok(AppEvent::RepoRemoved { repo_id }) => {
                    removed = true;
                    closing.extend(self.slots.lock().remove(&repo_id));
                }
                // The operator came back, and a phone has no watcher that saw what changed.
                Ok(AppEvent::Resumed) => self.doubt(),
                // Events were lost, so no index can be trusted.
                Err(TryRecvError::Lagged(_)) => self.doubt(),
                Ok(_) => {}
                Err(TryRecvError::Empty | TryRecvError::Closed) => break,
            }
        }
        if removed {
            self.forget(closing);
        }
    }

    // Deletes the databases of removed repos, once no question uses them.
    fn forget(&self, closing: Vec<Arc<IndexSlot>>) {
        let folder = self.folder.clone();
        tokio::spawn(async move {
            let closed = tokio::task::spawn_blocking(move || {
                for slot in closing {
                    slot.close();
                }
            });
            if closed.await.is_ok() {
                folder.sweep().await;
            }
        });
    }

    fn doubt(&self) {
        for (repo_id, slot) in self.slots.lock().iter_mut() {
            if slot.failed() {
                *slot = self.new_slot(repo_id, slot.root().clone(), Some(slot.clone()));
            } else {
                slot.doubt();
            }
        }
    }

    fn new_slot(
        &self,
        repo_id: &str,
        root: PathBuf,
        before: Option<Arc<IndexSlot>>,
    ) -> Arc<IndexSlot> {
        let file = self.folder.file(repo_id);
        IndexSlot::new_shared(repo_id.to_string(), root, file, before)
    }

    // The slot of a repo, with a build started when there is none, or the last one failed.
    fn slot(&self, repo_id: &str) -> Result<Arc<IndexSlot>, anyhow::Error> {
        let root = self.repos.root(repo_id)?;
        let mut slots = self.slots.lock();
        if let Some(slot) = slots.get(repo_id)
            && !slot.failed()
            && *slot.root() == root
        {
            return Ok(slot.clone());
        }
        if !root.is_dir() {
            anyhow::bail!("the notebook folder is not there");
        }
        let before = slots.get(repo_id).cloned();
        let slot = self.new_slot(repo_id, root, before);
        slots.insert(repo_id.to_string(), slot.clone());
        Ok(slot)
    }
}
