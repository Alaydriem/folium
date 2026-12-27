use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use parking_lot::Mutex;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tokio::time::Instant;

use super::notice_keeper::NoticeKeeper;
use super::repo_worker::RepoWorker;
use super::sync_context::SyncContext;
use super::{Schedule, Trigger};

// One worker for each repo that has sync on.
pub(crate) struct Workers {
    context: Arc<SyncContext>,
    running: Mutex<HashMap<String, RepoWorker>>,
    open: AtomicBool,
}

impl Workers {
    const QUEUE: usize = 64;

    pub fn new(context: Arc<SyncContext>) -> Self {
        Self {
            context,
            running: Mutex::new(HashMap::new()),
            open: AtomicBool::new(false),
        }
    }

    // Before this no worker starts: a rename that was cut off may still wait for its repair.
    pub fn open(&self) {
        self.open.store(true, Ordering::SeqCst);
    }

    // Starts, changes or stops the worker of a repo to fit its settings now.
    pub async fn refresh(&self, repo_id: &str) {
        let Ok(repo) = self.context.repos.get(repo_id).await else {
            self.remove(repo_id);
            return;
        };
        if !repo.settings.sync_on {
            self.context.unsent.remove(repo_id);
            NoticeKeeper::new(&self.context).forget(repo_id);
            if self.remove(repo_id) {
                // What the last sync found says nothing about the next time.
                self.context.slot(repo_id).status.lock().outcome = None;
            }
            self.context.publish(&repo);
            return;
        }
        if self.context.stopping() || !self.open.load(Ordering::SeqCst) {
            return;
        }
        let idle = Duration::from_secs(u64::from(repo.settings.sync_idle_secs));
        let mut running = self.running.lock();
        if let Some(worker) = running.get(repo_id) {
            let _ = worker.triggers.try_send(Trigger::Idle(idle));
            return;
        }
        let (triggers, receiver) = mpsc::channel(Self::QUEUE);
        let cancel = self.context.shutdown.child_token();
        let schedule = Schedule::new(Instant::now(), idle, Schedule::PERIOD);
        let context = self.context.clone();
        let id = repo_id.to_string();
        let task = tokio::spawn(schedule.drive(receiver, cancel.clone(), move || {
            let (context, id) = (context.clone(), id.clone());
            async move { context.sync(&id).await.ok().and_then(|(_, retry)| retry) }
        }));
        running.insert(
            repo_id.to_string(),
            RepoWorker {
                triggers,
                cancel,
                task,
            },
        );
    }

    // A queue that is full already holds what this trigger would ask for.
    pub fn trigger(&self, repo_id: &str, trigger: Trigger) {
        if let Some(worker) = self.running.lock().get(repo_id) {
            let _ = worker.triggers.try_send(trigger);
        }
    }

    pub fn trigger_all(&self, trigger: Trigger) {
        for worker in self.running.lock().values() {
            let _ = worker.triggers.try_send(trigger);
        }
    }

    // A sync that runs now ends by itself.
    pub fn remove(&self, repo_id: &str) -> bool {
        let removed = self.running.lock().remove(repo_id);
        if let Some(worker) = &removed {
            worker.cancel.cancel();
        }
        removed.is_some()
    }

    pub fn stop_all(&self) -> Vec<JoinHandle<()>> {
        self.running
            .lock()
            .drain()
            .map(|(_, worker)| {
                worker.cancel.cancel();
                worker.task
            })
            .collect()
    }
}
