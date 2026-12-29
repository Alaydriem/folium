use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use parking_lot::Mutex;
use tokio::sync::mpsc::{self, Sender, error::TrySendError};
use tokio::task::JoinHandle;
use tokio::time::Instant;

use super::notice_keeper::NoticeKeeper;
use super::repo_worker::RepoWorker;
use super::sync_context::SyncContext;
use super::{Look, Schedule, Trigger};

// One worker for each repo that has sync on.
pub(crate) struct Workers {
    context: Arc<SyncContext>,
    running: Mutex<HashMap<String, RepoWorker>>,
    // The repos whose light looks are slow, also for a worker that starts later.
    slow: Arc<Mutex<HashSet<String>>>,
    open: AtomicBool,
    // The looks of all repos are counted from here.
    since: Instant,
}

impl Workers {
    const QUEUE: usize = 64;

    pub fn new(context: Arc<SyncContext>) -> Self {
        Self {
            context,
            running: Mutex::new(HashMap::new()),
            slow: Arc::default(),
            open: AtomicBool::new(false),
            since: Instant::now(),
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
        self.context.stuck.rename(repo_id, &repo.name);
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
        let mut schedule = Schedule::new(Instant::now(), idle, Schedule::PERIOD);
        // The lowest place that no repo has, so no two share one.
        let taken: Vec<u32> = running.values().map(|worker| worker.place).collect();
        let place = (0..).find(|place| !taken.contains(place)).unwrap_or(0);
        schedule.spread(self.since, place);
        schedule.set_slow(self.slow.lock().contains(repo_id));
        let context = self.context.clone();
        let id = repo_id.to_string();
        let sync = move || {
            let (context, id) = (context.clone(), id.clone());
            async move {
                let retry = context.sync(&id).await.ok().and_then(|(_, retry)| retry);
                (retry, context.went_well(&id))
            }
        };
        let context = self.context.clone();
        let surface = move || context.surface();
        let look = Arc::new(Look::new());
        let (context, id) = (self.context.clone(), repo_id.to_string());
        let look = move || {
            let (look, context, id) = (look.clone(), context.clone(), id.clone());
            async move { look.run(&context, &id).await }
        };
        let task = tokio::spawn(schedule.drive(receiver, cancel.clone(), sync, surface, look));
        running.insert(
            repo_id.to_string(),
            RepoWorker {
                triggers,
                cancel,
                task,
                place,
            },
        );
    }

    // A queue that is full already holds what this trigger would ask for.
    pub fn trigger(&self, repo_id: &str, trigger: Trigger) {
        if let Some(worker) = self.running.lock().get(repo_id) {
            let _ = worker.triggers.try_send(trigger);
        }
    }

    pub fn slow_looks(&self, repo_id: &str, slow: bool) {
        let running = self.running.lock();
        let mut set = self.slow.lock();
        if slow {
            set.insert(repo_id.to_string());
        } else {
            set.remove(repo_id);
        }
        let Some(sender) = running.get(repo_id).map(|w| w.triggers.clone()) else {
            return;
        };
        if let Err(TrySendError::Full(_)) = sender.try_send(Trigger::Slow(slow)) {
            Self::tell_later(sender, self.slow.clone(), repo_id.to_string());
        }
    }

    pub fn looks_slow(&self, repo_id: &str) -> bool {
        self.slow.lock().contains(repo_id)
    }

    // What is read when there is room, so that an old word never comes after a newer one.
    fn tell_later(sender: Sender<Trigger>, slow: Arc<Mutex<HashSet<String>>>, repo_id: String) {
        tokio::spawn(async move {
            if let Ok(room) = sender.reserve().await {
                let set = slow.lock();
                room.send(Trigger::Slow(set.contains(&repo_id)));
            }
        });
    }

    // As `trigger`, for what must not be lost when the queue is full.
    pub fn tell(&self, repo_id: &str, trigger: Trigger) {
        let Some(sender) = self.running.lock().get(repo_id).map(|w| w.triggers.clone()) else {
            return;
        };
        if let Err(TrySendError::Full(trigger)) = sender.try_send(trigger) {
            tokio::spawn(async move {
                let _ = sender.send(trigger).await;
            });
        }
    }

    // As `tell`, for every repo.
    pub fn tell_all(&self, trigger: Trigger) {
        let repos: Vec<String> = self.running.lock().keys().cloned().collect();
        for repo_id in repos {
            self.tell(&repo_id, trigger);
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
