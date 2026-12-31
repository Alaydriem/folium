use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use common::structs::{AppEvent, ChangeSource, RepoChanged, RepoPath};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri_plugin_curia::curia;
use tokio::sync::mpsc::{self, Receiver};
use tokio::time::{Instant, timeout};
use tokio_util::sync::{CancellationToken, DropGuard};

use super::OutsideBoard;
use crate::events::EventBus;
use crate::services::files::Snapshot;
use crate::services::repos::RepoService;

// Watches the outside files that are open, for changes by other programs. It watches the folder
// of a file and nothing below it. What changed comes from the snapshot, which the writes of
// Folium are in already, so they stay silent.
pub struct OutsideWatcher {
    repos: Arc<RepoService>,
    events: EventBus,
    shutdown: CancellationToken,
    // Held while a watch starts, so that an end cannot pass it.
    watched: tokio::sync::Mutex<HashMap<(String, RepoPath), (RecommendedWatcher, DropGuard)>>,
}

impl OutsideWatcher {
    // How long it waits for more changes, and how long a steady stream can hold back a report.
    const QUIET: Duration = Duration::from_millis(200);
    const LONGEST: Duration = Duration::from_secs(2);

    pub fn new(repos: Arc<RepoService>, events: EventBus, shutdown: CancellationToken) -> Self {
        Self {
            repos,
            events,
            shutdown,
            watched: tokio::sync::Mutex::default(),
        }
    }

    pub fn new_shared(
        repos: Arc<RepoService>,
        events: EventBus,
        shutdown: CancellationToken,
    ) -> Arc<Self> {
        Arc::new(Self::new(repos, events, shutdown))
    }

    // Starts or ends the watch of one file of an outside place.
    pub async fn watch(&self, id: &str, path: RepoPath, on: bool) -> Result<(), anyhow::Error> {
        if !OutsideBoard::is_outside(id) {
            anyhow::bail!("only a file outside a notebook is watched here");
        }
        let mut watched = self.watched.lock().await;
        let key = (id.to_string(), path);
        if !on {
            watched.remove(&key);
            return Ok(());
        }
        if let Entry::Vacant(slot) = watched.entry(key) {
            let path = slot.key().1.clone();
            slot.insert(self.start(id, path).await?);
        }
        Ok(())
    }

    async fn start(
        &self,
        id: &str,
        path: RepoPath,
    ) -> Result<(RecommendedWatcher, DropGuard), anyhow::Error> {
        let held = self.repos.write_lock(id).lock_owned().await;
        let repos = self.repos.clone();
        let id = id.to_string();
        // One waiting signal is enough for any number of changes.
        let (sender, receiver) = mpsc::channel(1);
        let (watcher, id, root, path) = tokio::task::spawn_blocking(move || {
            let _held = held;
            let root = repos.place(&id)?;
            let file = path.to_path(&root);
            let folder = file
                .parent()
                .ok_or_else(|| anyhow::anyhow!("the file has no folder"))?;
            let mut watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
                let relevant = result.map_or(true, |event| {
                    event.need_rescan() || !matches!(event.kind, EventKind::Access(_))
                });
                if relevant {
                    let _ = sender.try_send(());
                }
            })?;
            watcher.watch(folder, RecursiveMode::NonRecursive)?;
            let now = Snapshot::of(&root, &path);
            let disk = repos.disk();
            let mut snapshots = disk.lock();
            let known = snapshots.entry(id.clone()).or_default();
            known.forget(&path);
            known.absorb(now);
            drop(snapshots);
            Ok::<_, anyhow::Error>((watcher, id, root, path))
        })
        .await??;

        let ended = self.shutdown.child_token();
        let report = Self::report(
            receiver,
            self.repos.clone(),
            self.events.clone(),
            id,
            root,
            path,
        );
        let until = ended.clone();
        tokio::spawn(async move {
            tokio::select! {
                () = until.cancelled() => {}
                () = report => {}
            }
        });
        Ok((watcher, ended.drop_guard()))
    }

    async fn report(
        mut signals: Receiver<()>,
        repos: Arc<RepoService>,
        events: EventBus,
        id: String,
        root: PathBuf,
        path: RepoPath,
    ) {
        while signals.recv().await.is_some() {
            let first = Instant::now();
            while first.elapsed() < Self::LONGEST
                && matches!(timeout(Self::QUIET, signals.recv()).await, Ok(Some(())))
            {}

            // With the write lock, no write of Folium is half done while it looks.
            let held = repos.write_lock(&id).lock_owned().await;
            let (disk, key, folder, file) = (repos.disk(), id.clone(), root.clone(), path.clone());
            let changed = tokio::task::spawn_blocking(move || {
                let _held = held;
                let newer = Snapshot::of(&folder, &file);
                let mut snapshots = disk.lock();
                let Some(known) = snapshots.get_mut(&key) else {
                    return false;
                };
                let changed = known.changed(&newer).iter().any(|at| at == file.as_str());
                known.forget(&file);
                known.absorb(newer);
                changed
            })
            .await;

            match changed {
                Ok(true) => events.publish(AppEvent::OutsideChanged(RepoChanged {
                    repo_id: id.clone(),
                    paths: vec![path.to_string()],
                    source: ChangeSource::Outside,
                })),
                Ok(false) => {}
                Err(_) => curia::warn!("could not look for changes of an outside file"),
            }
        }
    }
}
