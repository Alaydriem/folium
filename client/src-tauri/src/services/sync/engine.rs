use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use common::request::ConnectSync;
use common::structs::sync::backend::StopFlag;
use common::structs::{
    AppEvent, BroughtBack, ChangeSource, ConflictAnswer, DeletionAnswer, HiddenGroup,
    HistoryChange, HistoryEntry, NoteDates, NoteVersions, OldTextBack, RepoPath, SetupOutcome,
    SyncState, SyncTrouble, VersionPlace, VersionText,
};
use parking_lot::Mutex;
use tauri_plugin_curia::curia;
use tokio::sync::broadcast::{Receiver, error::RecvError};
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

use super::conflict_resolver::ConflictResolver;
use super::leave_run::LeaveRun;
use super::notice_keeper::NoticeKeeper;
use super::repo_actions::RepoActions;
use super::sync_context::SyncContext;
use super::sync_setup::SyncSetup;
use super::version_keeper::VersionKeeper;
use super::waiting_run::WaitingRun;
use super::workers::Workers;
use super::{
    GitNetwork, Look, Looked, RepoProvisioner, RunAnswer, Surface, SyncStep, Trigger, Unsent,
};
use crate::app_paths::AppPaths;
use crate::credentials::TokenStore;
use crate::events::EventBus;
use crate::host::SyncHostType;
use crate::services::files::FileService;
use crate::services::read_notes::ReadNotes;
use crate::services::repos::RepoService;
use crate::services::trash::TrashService;

// Decides when each repo syncs, and when the person must be asked.
pub struct SyncEngine {
    context: Arc<SyncContext>,
    workers: Arc<Workers>,
    leave: Arc<LeaveRun>,
    setup: SyncSetup,
    tasks: Mutex<Vec<JoinHandle<()>>>,
    listening: AtomicBool,
}

impl SyncEngine {
    // The app closes in 2 seconds. Only a version that takes long to make holds it longer, for
    // `KEEP_WAIT` and `LAST_WAIT` together at the most.
    const STOP_WAIT: Duration = Duration::from_millis(1500);
    // How long a stop waits for the versions of what changed.
    const KEEP_WAIT: Duration = Duration::from_secs(3);
    // What tasks still get to end when the versions took all of `STOP_WAIT`.
    const LAST_WAIT: Duration = Duration::from_millis(250);

    #[allow(clippy::too_many_arguments)]
    pub fn new(
        paths: AppPaths,
        repos: Arc<RepoService>,
        files: Arc<FileService>,
        trash: Arc<TrashService>,
        read_notes: Arc<ReadNotes>,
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
            read_notes,
            tokens,
            events,
            shutdown,
            host,
            paths.data_dir,
        ));
        let workers = Arc::new(Workers::new(context.clone()));
        Self {
            setup: SyncSetup::new(context.clone(), workers.clone()),
            workers,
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
        read_notes: Arc<ReadNotes>,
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
            read_notes,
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
        self.context.pause_shown.send_replace(self.context.paused());
        self.leave.opened();
        self.listen();
        self.workers.open();
        Self::refresh_all(&self.context, &self.workers).await;
        let drive = tokio::spawn(self.leave.clone().drive());
        self.tasks.lock().push(drive);
    }

    // For the end of the app: the network of this process stays off after it. What changed gets
    // a version first, and nothing is sent.
    pub async fn stop(&self) {
        let begun = tokio::time::Instant::now();
        // Before the versions, or a sync that waits for a server would hold its repo.
        GitNetwork::stop();
        // After the cancel no sync commits.
        if !self.context.stopping() {
            self.keep_versions().await;
        }
        self.context.shutdown.cancel();
        let mut tasks = self.workers.stop_all();
        tasks.append(&mut self.tasks.lock());
        let slots = self.context.slots();
        let left = Self::STOP_WAIT.saturating_sub(begun.elapsed());
        let ended = tokio::time::timeout(left.max(Self::LAST_WAIT), async {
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

    // Connects a repo that has no address. A fault or a cancel leaves it as it was.
    pub async fn connect(&self, request: ConnectSync) -> Result<SetupOutcome, anyhow::Error> {
        self.setup.connect(request).await
    }

    pub fn cancel_connect(&self, repo_id: &str) {
        self.setup.cancel(repo_id);
    }

    // Call after the settings of the device paused or resumed all sync.
    pub async fn paused_changed(&self) {
        let paused = self.context.paused();
        self.context.pause_shown.send_replace(paused);
        for repo in self.context.repos.list().await.unwrap_or_default() {
            if paused {
                NoticeKeeper::new(&self.context).unplan(&repo);
            }
            self.context.publish(&repo);
        }
        // What changed in the meantime goes out at once. A sync that ran goes on to its end.
        if !paused {
            self.workers.trigger_all(Trigger::Now);
        }
    }

    pub fn pause_shown(&self) -> tokio::sync::watch::Receiver<bool> {
        self.context.pause_shown.subscribe()
    }

    // The repos that stand still until the person does something, by name.
    pub fn stuck(&self) -> tokio::sync::watch::Receiver<Vec<super::StuckRepo>> {
        self.context.stuck.watch()
    }

    // Every repo with sync on, at once.
    pub fn sync_all_now(&self) {
        self.workers.trigger_all(Trigger::Now);
    }

    // A hidden window looks at the servers less often.
    pub fn window_hidden(&self, hidden: bool) {
        self.context.hidden.store(hidden, Ordering::SeqCst);
        self.workers.trigger_all(Trigger::Surface);
        if hidden {
            self.note_left(None);
        }
    }

    // Makes the light looks of one repo slow, or gives them their usual times. Its full syncs stay.
    pub fn slow_looks(&self, repo_id: &str, slow: bool) {
        self.workers.slow_looks(repo_id, slow);
    }

    pub fn looks_slow(&self, repo_id: &str) -> bool {
        self.workers.looks_slow(repo_id)
    }

    // One look at once, without waiting for its time. It syncs when there is something new.
    pub fn look_now(&self, repo_id: &str) {
        self.workers.tell(repo_id, Trigger::Ring);
    }

    // Says that this device sent something of a repo, so that the others can be told.
    pub fn mark_pushed(&self, repo_id: &str) {
        self.context.mark_pushed(repo_id);
    }

    // The repos that sent something since the last call.
    pub fn take_pushed(&self) -> Vec<String> {
        self.context.pushed.lock().drain().collect()
    }

    // Ends when a repo sent something.
    pub async fn pushed(&self) {
        self.context.push_note.notified().await;
    }

    // None on a phone while Folium is not on the screen.
    pub fn surface(&self) -> Option<Surface> {
        self.context.surface()
    }

    // One light look at the server of a repo. It starts no sync by itself.
    pub async fn look(&self, repo_id: &str, look: &Look) -> Looked {
        look.run(&self.context, repo_id).await
    }

    pub fn note_changed(&self, repo_id: &str) {
        self.workers.trigger(repo_id, Trigger::Changed);
    }

    // The person left a note of this repo, or with None every note. It goes the way of the
    // changes, so that it cannot come before the save that it follows.
    pub fn note_left(&self, repo_id: Option<&str>) {
        self.context.events.publish(AppEvent::Left {
            repo_id: repo_id.map(str::to_string),
        });
    }

    // What takes longer than the limit gets its version at the next start.
    async fn keep_versions(&self) {
        let stop = StopFlag::new();
        let repos = self.context.repos.list().await.unwrap_or_default();
        let kept = repos
            .into_iter()
            .map(|repo| {
                let (context, stop) = (self.context.clone(), stop.clone());
                tokio::spawn(async move { context.keep_version(&repo.id, &stop).await })
            })
            .collect::<Vec<_>>();
        let ended = tokio::time::timeout(Self::KEEP_WAIT, async {
            for task in kept {
                let _ = task.await;
            }
        })
        .await;
        if ended.is_err() {
            stop.stop();
            curia::warn!("a version was not kept before the end");
        }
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

    // Ends when what waited as the app left the screen is sent, or the time for it is over.
    pub async fn leave_sent(&self) {
        // The page saves its open text at about the moment of the leave.
        const GRACE: Duration = Duration::from_secs(1);
        const LONGEST: Duration = Duration::from_secs(30);
        const LOOK: Duration = Duration::from_millis(50);
        let begun = tokio::time::Instant::now();
        tokio::time::sleep(GRACE).await;
        while self.leave.sending() && begun.elapsed() < LONGEST {
            tokio::time::sleep(LOOK).await;
        }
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

    pub async fn history_change(
        &self,
        repo_id: &str,
        entry_id: &str,
        path: RepoPath,
    ) -> Result<HistoryChange, anyhow::Error> {
        RepoActions::new(&self.context, repo_id)
            .history_change(entry_id, path)
            .await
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

    pub async fn note_versions(
        &self,
        repo_id: &str,
        path: RepoPath,
        limit: usize,
    ) -> Result<NoteVersions, anyhow::Error> {
        RepoActions::new(&self.context, repo_id)
            .versions(path, limit)
            .await
    }

    pub async fn note_version(
        &self,
        repo_id: &str,
        path: RepoPath,
        id: Option<String>,
        since: Option<VersionPlace>,
    ) -> Result<VersionText, anyhow::Error> {
        RepoActions::new(&self.context, repo_id)
            .version(path, id, since)
            .await
    }

    // Writes the version `id` of `version_path` as the note at `path`.
    pub async fn bring_back_version(
        &self,
        repo_id: &str,
        path: RepoPath,
        id: String,
        version_path: RepoPath,
    ) -> Result<BroughtBack, anyhow::Error> {
        VersionKeeper::new(&self.context, repo_id)
            .bring_back(path, id, version_path)
            .await
    }

    // False when the note does not hold that version any more.
    pub async fn undo_bring_back(
        &self,
        repo_id: &str,
        path: RepoPath,
        id: String,
        version_path: RepoPath,
        trash_id: String,
    ) -> Result<bool, anyhow::Error> {
        VersionKeeper::new(&self.context, repo_id)
            .undo(path, id, version_path, trash_id)
            .await
    }

    // The words that changed since the note was last read.
    pub async fn note_change_text(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<VersionText, anyhow::Error> {
        VersionKeeper::new(&self.context, repo_id)
            .change_text(path)
            .await
    }

    // Writes the text that was last read as the note. Only for a note with a mark.
    pub async fn bring_back_read_text(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<OldTextBack, anyhow::Error> {
        VersionKeeper::new(&self.context, repo_id)
            .bring_back_read(path)
            .await
    }

    // False when the note does not have `version` any more.
    pub async fn undo_read_text(
        &self,
        repo_id: &str,
        path: RepoPath,
        version: String,
        trash_id: String,
    ) -> Result<bool, anyhow::Error> {
        VersionKeeper::new(&self.context, repo_id)
            .undo_read(path, version, trash_id)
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
                    let trigger = match changed.source {
                        ChangeSource::Saved => Trigger::Typed,
                        _ => Trigger::Changed,
                    };
                    workers.trigger(&changed.repo_id, trigger);
                }
                Ok(AppEvent::Left { repo_id }) => match repo_id {
                    Some(repo_id) => workers.tell(&repo_id, Trigger::Left),
                    None => workers.tell_all(Trigger::Left),
                },
                Ok(AppEvent::RepoAdded { repo_id } | AppEvent::RepoUpdated { repo_id }) => {
                    workers.refresh(&repo_id).await;
                }
                Ok(AppEvent::RepoRemoved { repo_id }) => {
                    workers.remove(&repo_id);
                    context.forget(&repo_id);
                }
                Ok(AppEvent::Resumed) => workers.trigger_all(Trigger::Back),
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
