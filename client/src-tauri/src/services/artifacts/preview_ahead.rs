use std::cmp::Reverse;
use std::collections::VecDeque;
use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use common::structs::{AppEvent, EntryKind, PreviewTaken, Repo, RepoChanged, RepoPath};
use tauri_plugin_curia::curia;
use tokio::sync::broadcast::{Receiver, error::RecvError};
use tokio::time::{Instant, sleep_until};
use tokio_util::sync::CancellationToken;

use super::picture_work::PictureWork;
use super::{ArtifactListing, ArtifactProtocol, PreviewRenderer, PreviewService};
use crate::events::EventBus;
use crate::services::files::{Stamp, TreeBuilder};
use crate::services::repos::RepoService;

// Makes the pictures that are missing before a list asks for them: after the start, when the
// app comes back and after files changed. One at a time, and none while the app is away.
pub struct PreviewAhead<R: PreviewRenderer> {
    repos: Arc<RepoService>,
    protocol: Arc<ArtifactProtocol>,
    previews: Arc<PreviewService<R>>,
    bus: EventBus,
    events: Receiver<AppEvent>,
    shutdown: CancellationToken,
}

impl<R: PreviewRenderer + 'static> PreviewAhead<R> {
    // The start of the app has work of its own.
    const START: Duration = Duration::from_secs(5);
    // Changes come in bursts, so a round waits for the last one.
    const SETTLE: Duration = Duration::from_secs(3);
    // Between two pictures the device is free for the person.
    const GAP: Duration = Duration::from_secs(1);
    // A return to the app soon after a full round finds nothing new.
    const REST: Duration = Duration::from_secs(5 * 60);

    // It hears the events from here on.
    pub fn new(
        repos: Arc<RepoService>,
        protocol: Arc<ArtifactProtocol>,
        previews: Arc<PreviewService<R>>,
        bus: EventBus,
        shutdown: CancellationToken,
    ) -> Self {
        let events = bus.subscribe();
        Self {
            repos,
            protocol,
            previews,
            bus,
            events,
            shutdown,
        }
    }

    pub async fn run(mut self) {
        let shutdown = self.shutdown.clone();
        let previews = self.previews.clone();
        let start = Instant::now() + Self::START;
        // When the next round begins.
        let mut due = Some(start);
        let mut round: VecDeque<PictureWork> = VecDeque::new();
        // When the last round that went through all of it ended. None after one that did not.
        let mut full: Option<Instant> = None;
        // Kept over the events, so that a busy bus does not restart the wait.
        let mut free = std::pin::pin!(previews.quiet(Self::GAP));
        loop {
            if due.is_some_and(|at| at <= Instant::now()) {
                due = None;
                let found = self.missing().await;
                full = found
                    .as_ref()
                    .is_some_and(VecDeque::is_empty)
                    .then(Instant::now);
                round = found.unwrap_or_default();
                free.set(previews.quiet(Self::GAP));
                continue;
            }
            tokio::select! {
                () = shutdown.cancelled() => break,
                event = self.events.recv() => match event {
                    Ok(AppEvent::Resumed) => {
                        let rested = full.is_none_or(|at| at.elapsed() >= Self::REST);
                        if round.is_empty() && rested {
                            due = Some(Instant::now().max(start));
                        }
                    }
                    Ok(AppEvent::RepoRemoved { repo_id }) => {
                        round.retain(|work| work.repo_id != repo_id);
                        self.forget(repo_id).await;
                    }
                    Ok(event) => {
                        if let Some(at) = Self::due_after(&event) {
                            due = Some(at.max(start));
                        }
                    }
                    Err(RecvError::Lagged(_)) => due = Some(Instant::now().max(start)),
                    Err(RecvError::Closed) => break,
                },
                () = sleep_until(due.unwrap_or(start)), if due.is_some() => {}
                () = &mut free, if !round.is_empty() => {
                    // A round that was stopped begins again when the app comes back.
                    if !previews.ready() {
                        round.clear();
                        full = None;
                    } else if let Some(work) = round.pop_front() {
                        tokio::select! {
                            () = shutdown.cancelled() => break,
                            () = self.take(work) => {}
                        }
                        if round.is_empty() {
                            full = Some(Instant::now());
                        }
                    }
                    free.set(previews.quiet(Self::GAP));
                }
            }
        }
    }

    // The pictures of a repo that is gone go with it.
    async fn forget(&self, repo_id: String) {
        let previews = self.previews.clone();
        let swept = tokio::task::spawn_blocking(move || previews.sweep(&repo_id, &[]));
        if let Err(e) = swept.await {
            curia::warn!("could not remove old previews", { "error": e.to_string() });
        }
    }

    // When a round is due because of this event.
    fn due_after(event: &AppEvent) -> Option<Instant> {
        match event {
            AppEvent::RepoAdded { .. } => Some(Instant::now()),
            AppEvent::RepoChanged(changed) if Self::names_a_pictured_file(changed) => {
                Some(Instant::now() + Self::SETTLE)
            }
            _ => None,
        }
    }

    fn names_a_pictured_file(changed: &RepoChanged) -> bool {
        changed.paths.iter().any(|path| {
            matches!(
                TreeBuilder::kind(path),
                EntryKind::Artifact | EntryKind::Image
            )
        })
    }

    // What has no picture, in all repos, the newest first. None when it cannot be looked for,
    // as while the app is away.
    async fn missing(&self) -> Option<VecDeque<PictureWork>> {
        if !self.previews.takes() || !self.previews.ready() {
            return None;
        }
        let repos = match self.repos.list().await {
            Ok(repos) => repos,
            Err(e) => {
                curia::warn!("could not list the repos", { "error": e.to_string() });
                return None;
            }
        };
        let mut work = Vec::new();
        for repo in repos.into_iter().filter(|repo| !repo.missing) {
            let (protocol, previews) = (self.protocol.clone(), self.previews.clone());
            let repo_id = repo.id.clone();
            let found =
                tokio::task::spawn_blocking(move || Self::missing_in(&repo, &protocol, &previews))
                    .await
                    .unwrap_or_else(|e| Err(e.into()));
            match found {
                Ok(found) => work.extend(found),
                Err(e) => curia::warn!("could not look for missing previews", {
                    "repo_id": repo_id,
                    "error": e.to_string(),
                }),
            }
        }
        work.sort_by_key(|work| Reverse(work.modified_ms));
        Some(work.into())
    }

    // It reads the disk: call it on a blocking thread.
    fn missing_in(
        repo: &Repo,
        protocol: &ArtifactProtocol,
        previews: &PreviewService<R>,
    ) -> Result<Vec<PictureWork>, anyhow::Error> {
        let files = ArtifactListing::files(Path::new(&repo.root))?;
        Ok(files
            .into_iter()
            .filter(|(_, kind, file)| previews.pictured(*kind, file))
            .filter_map(|(path, kind, file)| {
                // A page that does not run, such as one in a hidden folder, has no address.
                let url = if kind == EntryKind::Image {
                    protocol.copy_url(&repo.id, &path)
                } else {
                    protocol.preview_url(&repo.id, &path)
                }
                .ok()?;
                let modified_ms = Stamp::millis(&fs::metadata(&file).ok()?);
                previews
                    .missing(&repo.id, &path, &file)
                    .then(|| PictureWork {
                        repo_id: repo.id.clone(),
                        path,
                        file,
                        url,
                        modified_ms,
                    })
            })
            .collect())
    }

    async fn take(&self, work: PictureWork) {
        // A list can have had it made since the round was put together.
        if self.removed(&work).await {
            return;
        }
        let before = Self::modified(&work.file).await;
        let PictureWork {
            repo_id,
            path,
            file,
            url,
            ..
        } = work;
        let address = self.previews.preview(&repo_id, &path, &file, &url).await;
        // A picture that cannot be copied is told of too, so that its card stops waiting.
        if address.is_none() && !self.no_copy(&repo_id, &path, &file).await {
            return;
        }
        // A picture of a file that changed in the meantime is not told of.
        match before {
            Some(modified_ms) if Self::modified(&file).await == Some(modified_ms) => {
                self.bus.publish(AppEvent::PreviewTaken(PreviewTaken {
                    repo_id,
                    path: path.to_string(),
                    modified_ms,
                    address,
                }));
            }
            _ => {}
        }
    }

    async fn removed(&self, work: &PictureWork) -> bool {
        let previews = self.previews.clone();
        let (repo_id, path, file) = (work.repo_id.clone(), work.path.clone(), work.file.clone());
        tokio::task::spawn_blocking(move || previews.removed(&repo_id, &path, &file))
            .await
            .unwrap_or(false)
    }

    // Whether this is a picture file that no copy will be made of.
    async fn no_copy(&self, repo_id: &str, path: &RepoPath, file: &Path) -> bool {
        if TreeBuilder::kind(path.as_str()) != EntryKind::Image {
            return false;
        }
        let previews = self.previews.clone();
        let (repo_id, path, file) = (repo_id.to_string(), path.clone(), file.to_path_buf());
        tokio::task::spawn_blocking(move || previews.gave_up(&repo_id, &path, &file))
            .await
            .unwrap_or(false)
    }

    async fn modified(file: &Path) -> Option<u64> {
        let metadata = tokio::fs::metadata(file).await.ok()?;
        Some(Stamp::millis(&metadata))
    }
}
