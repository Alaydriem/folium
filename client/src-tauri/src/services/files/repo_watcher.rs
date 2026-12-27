use std::ffi::OsStr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use common::structs::{AppEvent, ChangeSource, RepoChanged};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri_plugin_curia::curia;
use tokio::sync::mpsc::{self, Receiver};
use tokio::time::{Instant, timeout};
use tokio_util::sync::CancellationToken;

use super::{DiskState, RepoRecovery, Snapshot};
use crate::events::EventBus;

// Watches one repo for changes by other programs. An event of the system only says that something
// happened; what changed comes from the snapshot, so a lost event loses nothing and the writes of
// Folium, which are in the snapshot already, stay silent. It stops when it is dropped.
pub struct RepoWatcher {
    _watcher: RecommendedWatcher,
}

impl RepoWatcher {
    // How long it waits for more changes, and how long a steady stream can hold back a report.
    const QUIET: Duration = Duration::from_millis(200);
    const LONGEST: Duration = Duration::from_secs(2);

    // Takes the first snapshot. It blocks, and it must run inside the async runtime.
    pub fn start(
        repo_id: String,
        root: PathBuf,
        disk: Arc<DiskState>,
        lock: Arc<tokio::sync::Mutex<()>>,
        events: EventBus,
        shutdown: CancellationToken,
    ) -> Result<Self, anyhow::Error> {
        // One waiting signal is enough for any number of changes.
        let (sender, receiver) = mpsc::channel(1);
        let mut watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
            // A system that lost events says so, and then names no path.
            let relevant = result.map_or(true, |event| {
                event.need_rescan()
                    || (!matches!(event.kind, EventKind::Access(_))
                        && event.paths.iter().any(|path| {
                            !path
                                .components()
                                .any(|part| part.as_os_str() == OsStr::new(".git"))
                        }))
            });
            if relevant {
                let _ = sender.try_send(());
            }
        })?;
        watcher.watch(&root, RecursiveMode::Recursive)?;

        RepoRecovery::run(&root);
        let newer = Snapshot::take(&root);
        // A snapshot from before the folder was gone tells what changed while nothing watched.
        let changed = {
            let mut snapshots = disk.lock();
            let changed = snapshots.get(&repo_id).map(|known| known.changed(&newer));
            snapshots.insert(repo_id.clone(), newer);
            changed.unwrap_or_default()
        };
        Self::announce(&events, &repo_id, changed);

        tokio::spawn(async move {
            tokio::select! {
                () = shutdown.cancelled() => {}
                () = Self::report(receiver, repo_id, root, disk, lock, events) => {}
            }
        });
        Ok(Self { _watcher: watcher })
    }

    async fn report(
        mut signals: Receiver<()>,
        repo_id: String,
        root: PathBuf,
        disk: Arc<DiskState>,
        lock: Arc<tokio::sync::Mutex<()>>,
        events: EventBus,
    ) {
        while signals.recv().await.is_some() {
            let first = Instant::now();
            while first.elapsed() < Self::LONGEST
                && matches!(timeout(Self::QUIET, signals.recv()).await, Ok(Some(())))
            {}

            // With the write lock, no write of Folium is half done while it looks.
            let held = lock.clone().lock_owned().await;
            let (id, folder, state) = (repo_id.clone(), root.clone(), disk.clone());
            let changed = tokio::task::spawn_blocking(move || {
                let _held = held;
                // A root that is gone is not a delete of every file.
                if !folder.is_dir() {
                    return None;
                }
                // The disk is read before the lock that all repos share.
                let newer = Snapshot::take(&folder);
                let mut snapshots = state.lock();
                let known = snapshots.get_mut(&id)?;
                let paths = known.changed(&newer);
                *known = newer;
                Some(paths)
            })
            .await;

            match changed {
                Ok(paths) => Self::announce(&events, &repo_id, paths.unwrap_or_default()),
                Err(e) => {
                    curia::warn!("could not look for changes", {
                        "repo_id": repo_id.as_str(),
                        "error": e.to_string(),
                    });
                }
            }
        }
    }

    fn announce(events: &EventBus, repo_id: &str, paths: Vec<String>) {
        if !paths.is_empty() {
            events.publish(AppEvent::RepoChanged(RepoChanged {
                repo_id: repo_id.to_string(),
                paths,
                source: ChangeSource::Outside,
            }));
        }
    }
}
