use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use common::structs::sync::backend::StopFlag;
use common::structs::{
    AppEvent, ChangeSource, ConflictAnswer, DeletionAnswer, HiddenGroup, HistoryEntry, NoteDates,
    RepoPath, SyncState, SyncTrouble,
};
use parking_lot::Mutex;
use tauri_plugin_curia::curia;
use tokio::sync::broadcast::{Receiver, error::RecvError};
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

use super::conflict_resolver::ConflictResolver;
use super::leave_run::LeaveRun;
use super::repo_actions::RepoActions;
use super::sync_context::SyncContext;
use super::waiting_run::WaitingRun;
use super::workers::Workers;
use super::{GitNetwork, RepoProvisioner, RunAnswer, SyncStep, Trigger, Unsent};
use crate::app_paths::AppPaths;
use crate::credentials::TokenStore;
use crate::events::EventBus;
use crate::host::SyncHostType;
use crate::services::files::FileService;
use crate::services::repos::RepoService;
use crate::services::trash::TrashService;

// Decides when each repo syncs, and when the person must be asked.
pub struct SyncEngine {
    context: Arc<SyncContext>,
    workers: Arc<Workers>,
    leave: Arc<LeaveRun>,
    tasks: Mutex<Vec<JoinHandle<()>>>,
    listening: AtomicBool,
}

impl SyncEngine {
    // How long a stop waits for syncs that run. The app must close in 2 seconds.
    const STOP_WAIT: Duration = Duration::from_millis(1500);

    #[allow(clippy::too_many_arguments)]
    pub fn new(
        paths: AppPaths,
        repos: Arc<RepoService>,
        files: Arc<FileService>,
        trash: Arc<TrashService>,
        _provisioner: Arc<RepoProvisioner>,
        tokens: Arc<TokenStore>,
        events: EventBus,
        shutdown: CancellationToken,
        host: Arc<SyncHostType>,
    ) -> Self {
        let context = Arc::new(SyncContext::new(
            repos,
            files,
            trash,
            tokens,
            events,
            shutdown,
            host,
            paths.data_dir,
        ));
        Self {
            workers: Arc::new(Workers::new(context.clone())),
            leave: Arc::new(LeaveRun::new(context.clone())),
            context,
            tasks: Mutex::new(Vec::new()),
            listening: AtomicBool::new(false),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn new_shared(
        paths: AppPaths,
        repos: Arc<RepoService>,
        files: Arc<FileService>,
        trash: Arc<TrashService>,
        provisioner: Arc<RepoProvisioner>,
        tokens: Arc<TokenStore>,
        events: EventBus,
        shutdown: CancellationToken,
        host: Arc<SyncHostType>,
    ) -> Arc<Self> {
        Arc::new(Self::new(
            paths,
            repos,
            files,
            trash,
            provisioner,
            tokens,
            events,
            shutdown,
            host,
        ))
    }

    // Called at each boundary between two steps of a sync, on the task that runs it.
    pub fn set_step_probe(&self, probe: fn(SyncStep)) {
        *self.context.probe.lock() = Some(probe);
    }

    // Marks changes as unsent from now on. No sync begins by itself before `start`.
    pub fn listen(&self) {
        if self.listening.swap(true, Ordering::SeqCst) {
            return;
        }
        let follow = Self::follow(
            self.context.clone(),
            self.workers.clone(),
            self.leave.clone(),
            self.context.events.subscribe(),
        );
        self.tasks.lock().push(tokio::spawn(follow));
    }

    // Syncs every repo that has sync on, and follows changes from then on.
    pub async fn start(&self) {
        self.leave.opened();
        self.listen();
        self.workers.open();
        Self::refresh_all(&self.context, &self.workers).await;
        let drive = tokio::spawn(self.leave.clone().drive());
        self.tasks.lock().push(drive);
    }

    pub async fn stop(&self) {
        GitNetwork::stop();
        self.context.shutdown.cancel();
        let mut tasks = self.workers.stop_all();
        tasks.append(&mut self.tasks.lock());
        let slots = self.context.slots();
        let ended = tokio::time::timeout(Self::STOP_WAIT, async {
            for task in tasks {
                let _ = task.await;
            }
            // Syncs that a command started.
            for slot in slots {
                drop(slot.gate.lock().await);
            }
        })
        .await;
        if ended.is_err() {
            curia::warn!("a sync was still running at the end");
        }
    }

    // Returns whether the address needs a token that is not there.
    // It waits for a sync that runs, so that one sync never uses two addresses.
    pub async fn set_address(&self, repo_id: &str, address: &str) -> Result<bool, anyhow::Error> {
        let slot = self.context.slot(repo_id);
        let token_needed = {
            let _gate = slot.gate.lock().await;
            let saved = self.context.repos.set_address(repo_id, address).await?;
            let Some(token_needed) = saved else {
                return Ok(false);
            };
            self.context.new_address(repo_id);
            token_needed
        };
        self.context.changed(repo_id).await;
        self.workers.refresh(repo_id).await;
        self.workers.trigger(repo_id, Trigger::Now);
        Ok(token_needed)
    }

    pub fn note_changed(&self, repo_id: &str) {
        self.workers.trigger(repo_id, Trigger::Changed);
    }

    // Only the top message of an error reaches the page, so it must say all of it.
    pub async fn sync_now(&self, repo_id: &str) -> Result<SyncState, anyhow::Error> {
        Ok(self.context.sync(repo_id).await?.0)
    }

    // As `sync_now`, but `stop` ends it soon with a clean repo.
    pub async fn sync_with(
        &self,
        repo_id: &str,
        stop: &StopFlag,
    ) -> Result<SyncState, anyhow::Error> {
        Ok(self.context.sync_with(repo_id, stop).await?.0)
    }

    // Sends what waits in each repo. It needs no started engine, so a run with no window uses it.
    pub async fn run_waiting(&self, stop: StopFlag) -> RunAnswer {
        WaitingRun::new(self.context.clone(), stop).run().await
    }

    // The app is no longer on the screen. What waits is sent at once.
    pub fn leave(&self) {
        self.leave.leave();
    }

    pub fn came_back(&self) {
        self.leave.came_back();
    }

    // Also true for an engine that was never started, because it has no window.
    pub fn is_away(&self) -> bool {
        self.context.is_away()
    }

    // Work that is not on the server, or None.
    pub fn unsent(&self, repo_id: &str) -> Option<Unsent> {
        self.context.unsent.load(repo_id)
    }

    // While a question or a conflict is open, `NeedsYou` wins over `Idle` and `Offline`.
    pub async fn state(&self, repo_id: &str) -> Result<SyncState, anyhow::Error> {
        self.context.state(repo_id).await
    }

    // Why the repo does not sync without the person, or None.
    pub async fn trouble(&self, repo_id: &str) -> Result<Option<SyncTrouble>, anyhow::Error> {
        self.context.trouble(repo_id).await
    }

    pub async fn answer_deletions(
        &self,
        repo_id: &str,
        answer: DeletionAnswer,
    ) -> Result<SyncState, anyhow::Error> {
        self.context.answer_deletions(repo_id, answer).await
    }

    pub async fn answer_conflict(
        &self,
        repo_id: &str,
        path: RepoPath,
        answer: ConflictAnswer,
    ) -> Result<SyncState, anyhow::Error> {
        ConflictResolver::new(&self.context, repo_id)
            .answer(path, answer)
            .await
    }

    pub async fn hidden(&self, repo_id: &str) -> Result<Vec<HiddenGroup>, anyhow::Error> {
        RepoActions::new(&self.context, repo_id).hidden().await
    }

    // None is the group of hidden files in the repo root.
    pub async fn keep_hidden(
        &self,
        repo_id: &str,
        folder: Option<RepoPath>,
    ) -> Result<(), anyhow::Error> {
        RepoActions::new(&self.context, repo_id)
            .keep_hidden(folder)
            .await
    }

    pub async fn history(&self, repo_id: &str) -> Result<Vec<HistoryEntry>, anyhow::Error> {
        RepoActions::new(&self.context, repo_id).history().await
    }

    pub async fn note_dates(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<NoteDates, anyhow::Error> {
        RepoActions::new(&self.context, repo_id)
            .note_dates(path)
            .await
    }

    // For an entry that deleted the file, this is the content from before the deletion.
    pub async fn restore_version(
        &self,
        repo_id: &str,
        entry_id: &str,
        path: RepoPath,
    ) -> Result<(), anyhow::Error> {
        RepoActions::new(&self.context, repo_id)
            .restore_version(entry_id, path)
            .await
    }

    async fn refresh_all(context: &SyncContext, workers: &Workers) {
        match context.repos.list().await {
            Ok(repos) => {
                for repo in repos {
                    workers.refresh(&repo.id).await;
                }
            }
            Err(e) => curia::warn!("could not read the repos", { "error": e.to_string() }),
        }
    }

    async fn follow(
        context: Arc<SyncContext>,
        workers: Arc<Workers>,
        leave: Arc<LeaveRun>,
        mut events: Receiver<AppEvent>,
    ) {
        loop {
            let event = tokio::select! {
                () = context.shutdown.cancelled() => break,
                event = events.recv() => event,
            };
            match event {
                // What a sync wrote needs no sync.
                Ok(AppEvent::RepoChanged(changed)) if changed.source != ChangeSource::Sync => {
                    context.changed(&changed.repo_id).await;
                    leave.changed();
                    workers.trigger(&changed.repo_id, Trigger::Changed);
                }
                Ok(AppEvent::RepoAdded { repo_id } | AppEvent::RepoUpdated { repo_id }) => {
                    workers.refresh(&repo_id).await;
                }
                Ok(AppEvent::RepoRemoved { repo_id }) => {
                    workers.remove(&repo_id);
                    context.forget(&repo_id);
                }
                Ok(AppEvent::Resumed) => workers.trigger_all(Trigger::Now),
                Err(RecvError::Lagged(_)) => {
                    Self::refresh_all(&context, &workers).await;
                    // One of the lost events can be a change of any repo.
                    for repo in context.repos.list().await.unwrap_or_default() {
                        context.changed(&repo.id).await;
                    }
                    leave.changed();
                    workers.trigger_all(Trigger::Changed);
                }
                Err(RecvError::Closed) => break,
                Ok(_) => {}
            }
        }
    }
}
