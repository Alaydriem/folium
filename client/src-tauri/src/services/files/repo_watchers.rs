use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use common::structs::AppEvent;
use parking_lot::Mutex;
use tauri_plugin_curia::curia;
use tokio::sync::broadcast::{Receiver, error::RecvError};
use tokio::time::{Instant, interval_at};
use tokio_util::sync::CancellationToken;

use super::RepoWatcher;
use crate::events::EventBus;
use crate::services::repos::RepoService;

// The watcher of each repo that is in the list and on disk.
pub struct RepoWatchers {
    repos: Arc<RepoService>,
    events: EventBus,
    shutdown: CancellationToken,
    watchers: Mutex<HashMap<String, RepoWatcher>>,
}

impl RepoWatchers {
    // How often it looks for a repo folder that went or came back, as a drive does.
    const LOOK: Duration = Duration::from_secs(3);

    pub fn new(repos: Arc<RepoService>, events: EventBus, shutdown: CancellationToken) -> Self {
        Self {
            repos,
            events,
            shutdown,
            watchers: Mutex::new(HashMap::new()),
        }
    }

    // Starts the watcher of a repo that has none, or stops it when the repo folder is not there.
    pub async fn watch(&self, repo_id: &str) {
        let root = self.repos.root(repo_id).ok().filter(|root| root.is_dir());
        let Some(root) = root else {
            self.stop(repo_id);
            return;
        };
        if self.watchers.lock().contains_key(repo_id) {
            return;
        }
        let held = self.repos.write_lock(repo_id).lock_owned().await;
        let id = repo_id.to_string();
        let disk = self.repos.disk();
        let lock = self.repos.write_lock(repo_id);
        let events = self.events.clone();
        let shutdown = self.shutdown.child_token();
        let started = tokio::task::spawn_blocking(move || {
            let _held = held;
            RepoWatcher::start(id, root, disk, lock, events, shutdown)
        })
        .await
        .map_err(anyhow::Error::from)
        .and_then(|started| started);
        match started {
            Ok(watcher) => {
                self.watchers
                    .lock()
                    .entry(repo_id.to_string())
                    .or_insert(watcher);
            }
            Err(e) => {
                curia::warn!("could not watch a repo", {
                    "repo_id": repo_id,
                    "error": e.to_string(),
                });
            }
        }
    }

    pub fn stop(&self, repo_id: &str) {
        self.watchers.lock().remove(repo_id);
    }

    pub async fn watch_all(&self) {
        match self.repos.list().await {
            Ok(repos) => {
                self.watchers
                    .lock()
                    .retain(|id, _| repos.iter().any(|repo| repo.id == *id));
                for repo in &repos {
                    self.watch(&repo.id).await;
                }
            }
            Err(e) => {
                curia::warn!("could not watch the repos", { "error": e.to_string() });
            }
        }
    }

    // Starts and stops watchers as the list of repos changes, until shutdown.
    pub async fn follow(&self, mut events: Receiver<AppEvent>) {
        let mut look = interval_at(Instant::now() + Self::LOOK, Self::LOOK);
        loop {
            let event = tokio::select! {
                () = self.shutdown.cancelled() => break,
                event = events.recv() => event,
                _ = look.tick() => {
                    self.watch_all().await;
                    continue;
                }
            };
            match event {
                Ok(AppEvent::RepoAdded { repo_id } | AppEvent::RepoUpdated { repo_id }) => {
                    self.watch(&repo_id).await;
                }
                Ok(AppEvent::RepoRemoved { repo_id }) => self.stop(&repo_id),
                Err(RecvError::Lagged(_)) => self.watch_all().await,
                Err(RecvError::Closed) => break,
                Ok(_) => {}
            }
        }
    }
}
