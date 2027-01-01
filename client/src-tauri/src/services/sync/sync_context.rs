use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use common::errors::SyncError;
use common::structs::sync::backend::{FileHistory, PushWatch, StopFlag};
use common::structs::{
    AppEvent, DeletionAnswer, Repo, RepoPath, SyncState, SyncStateChanged, SyncTrouble,
    SyncTroubleChanged, TroubleKind,
};
use common::traits::SyncBackend;
use moka::sync::Cache;
use parking_lot::Mutex;
use tokio::sync::{Notify, watch};
use tokio_util::sync::CancellationToken;

use super::notice_keeper::NoticeKeeper;
use super::quiet_login::QuietLogin;
use super::repo_slot::RepoSlot;
use super::retry_rule::RetryRule;
use super::run_outcome::RunOutcome;
use super::state_text::StateText;
use super::stuck_repos::StuckRepos;
use super::sync_record::SyncRecord;
use super::sync_run::SyncRun;
use super::sync_store::SyncStore;
use super::trouble_finder::TroubleFinder;
use super::unsent_store::UnsentStore;
use super::{LeftLocks, Surface, SyncBackendType, SyncStep};
use crate::credentials::TokenStore;
use crate::events::EventBus;
use crate::host::SyncHostType;
use crate::services::files::{FileService, RepoRecovery};
use crate::services::links::RenameJournal;
use crate::services::read_notes::ReadNotes;
use crate::services::repos::RepoService;
use crate::services::trash::TrashService;

// What the syncs of all repos share, and the state of each.
pub(crate) struct SyncContext {
    pub repos: Arc<RepoService>,
    pub files: Arc<FileService>,
    pub trash: Arc<TrashService>,
    pub read_notes: Arc<ReadNotes>,
    pub tokens: Arc<TokenStore>,
    pub events: EventBus,
    pub shutdown: CancellationToken,
    pub host: Arc<SyncHostType>,
    // None until the app says that it has a window.
    pub on_screen: Mutex<Option<bool>>,
    // The window of a computer is closed to the icon by the clock.
    pub hidden: AtomicBool,
    pub store: SyncStore,
    pub unsent: UnsentStore,
    pub journal: RenameJournal,
    pub probe: Mutex<Option<fn(SyncStep)>>,
    // The repos that sent something, until the sync server is told.
    pub pushed: Mutex<HashSet<String>>,
    pub push_note: Notify,
    // The repos that the person hears of also outside the window.
    pub stuck: StuckRepos,
    // Whether all sync of this device is off, for the icon by the clock.
    pub pause_shown: watch::Sender<bool>,
    pub histories: Cache<(String, RepoPath), FileHistory>,
    slots: Mutex<HashMap<String, Arc<RepoSlot>>>,
    // The repos whose left locks are gone. A lock that comes later is one of this process, also
    // when the repo is removed and added again, so this list never gets shorter.
    unlocked: Mutex<HashSet<PathBuf>>,
}

impl SyncContext {
    // How soon a sync tries again when another program is in the way.
    const BUSY_RETRY: Duration = Duration::from_secs(10);
    // How often a sync that waits looks for a stop.
    const LOOK: Duration = Duration::from_millis(50);
    const HISTORY_KEPT: Duration = Duration::from_secs(600);
    const HISTORIES: u64 = 512;

    #[allow(clippy::too_many_arguments)]
    pub fn new(
        repos: Arc<RepoService>,
        files: Arc<FileService>,
        trash: Arc<TrashService>,
        read_notes: Arc<ReadNotes>,
        tokens: Arc<TokenStore>,
        events: EventBus,
        shutdown: CancellationToken,
        host: Arc<SyncHostType>,
        data_dir: PathBuf,
    ) -> Self {
        Self {
            repos,
            files,
            trash,
            read_notes,
            tokens,
            events,
            shutdown,
            host,
            on_screen: Mutex::new(None),
            hidden: AtomicBool::new(false),
            store: SyncStore::new(data_dir.clone()),
            journal: RenameJournal::new(&data_dir),
            unsent: UnsentStore::new(data_dir),
            probe: Mutex::new(None),
            pushed: Mutex::new(HashSet::new()),
            push_note: Notify::new(),
            stuck: StuckRepos::new(),
            pause_shown: watch::Sender::new(false),
            histories: Cache::builder()
                .time_to_live(Self::HISTORY_KEPT)
                .max_capacity(Self::HISTORIES)
                .build(),
            slots: Mutex::new(HashMap::new()),
            unlocked: Mutex::new(HashSet::new()),
        }
    }

    pub fn mark_pushed(&self, repo_id: &str) {
        self.pushed.lock().insert(repo_id.to_string());
        self.push_note.notify_one();
    }

    pub fn slot(&self, repo_id: &str) -> Arc<RepoSlot> {
        self.slots
            .lock()
            .entry(repo_id.to_string())
            .or_default()
            .clone()
    }

    pub fn slots(&self) -> Vec<Arc<RepoSlot>> {
        self.slots.lock().values().cloned().collect()
    }

    pub fn forget(&self, repo_id: &str) {
        self.slots.lock().remove(repo_id);
        self.stuck.remove(repo_id);
        self.store.remove(repo_id);
        self.unsent.remove(repo_id);
        NoticeKeeper::new(self).forget(repo_id);
    }

    // What the old server answered, and what the person said about its changes, says nothing
    // about another one. The caller holds the gate of the repo.
    pub fn new_address(&self, repo_id: &str) {
        let mut record = self.store.load(repo_id);
        record.question = None;
        record.approved_in.clear();
        record.approved_out.clear();
        record.last_ok_ms = None;
        self.store.save(repo_id, &record);
        let slot = self.slot(repo_id);
        {
            let mut status = slot.status.lock();
            status.outcome = None;
            status.local = Some(false);
        }
        *slot.login.lock() = QuietLogin::default();
    }

    // With no window there is no word of it, so such a process counts as away.
    pub fn is_away(&self) -> bool {
        *self.on_screen.lock() != Some(true)
    }

    // None on a phone while Folium is not on the screen.
    pub fn surface(&self) -> Option<Surface> {
        if self.host.is_phone() {
            return (!self.is_away()).then_some(Surface::Phone);
        }
        Some(match self.hidden.load(Ordering::SeqCst) {
            true => Surface::Hidden,
            false => Surface::Open,
        })
    }

    // Whether the last sync of a repo came to its end with no fault.
    pub fn went_well(&self, repo_id: &str) -> bool {
        self.slot(repo_id).status.lock().outcome == Some(RunOutcome::Done)
    }

    pub fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_millis() as u64)
    }

    // Remembers that a repo with sync has work to send.
    pub async fn changed(&self, repo_id: &str) {
        let now_ms = Self::now_ms();
        let Ok(repo) = self.repos.get(repo_id).await else {
            return;
        };
        if !repo.settings.sync_on {
            return;
        }
        let marked = self.unsent.load(repo_id).is_some();
        if marked || Self::has_remote(PathBuf::from(repo.root)).await {
            self.unsent.mark(repo_id, now_ms);
        }
    }

    // A repo that cannot be opened now may well have one.
    async fn has_remote(root: PathBuf) -> bool {
        tokio::task::spawn_blocking(move || {
            SyncBackendType::open(&root).and_then(|backend| backend.lock_state())
        })
        .await
        .ok()
        .and_then(Result::ok)
        .is_none_or(|state| state.has_remote)
    }

    // Read one time for each repo, so that its state is right before its first sync. A run and a
    // new address keep it right after that.
    async fn locate(&self, repo: &Repo) {
        let slot = self.slot(&repo.id);
        if !repo.settings.sync_on || slot.status.lock().local.is_some() {
            return;
        }
        let local = !Self::has_remote(PathBuf::from(&repo.root)).await;
        // What a run or a new address found meanwhile is newer.
        slot.status.lock().local.get_or_insert(local);
    }

    // All sync of this device is off. No server is contacted, whatever asks for a sync.
    pub fn paused(&self) -> bool {
        self.repos.sync_paused()
    }

    pub fn stopping(&self) -> bool {
        self.shutdown.is_cancelled()
    }

    pub fn reached(&self, step: SyncStep) {
        let probe = *self.probe.lock();
        if let Some(probe) = probe {
            probe(step);
        }
    }

    pub async fn state(&self, repo_id: &str) -> Result<SyncState, anyhow::Error> {
        let repo = self.repos.get(repo_id).await?;
        self.locate(&repo).await;
        Ok(self.compose(&repo))
    }

    pub async fn trouble(&self, repo_id: &str) -> Result<Option<SyncTrouble>, anyhow::Error> {
        let repo = self.repos.get(repo_id).await?;
        let trouble = self.find_trouble(&repo);
        // The page knows of it now, so it must hear when this ends.
        self.slot(repo_id)
            .status
            .lock()
            .trouble
            .clone_from(&trouble);
        Ok(trouble)
    }

    // One sync, after any other of the same repo. The second value asks for another try.
    pub async fn sync(
        &self,
        repo_id: &str,
    ) -> Result<(SyncState, Option<Duration>), anyhow::Error> {
        self.sync_with(repo_id, &StopFlag::new()).await
    }

    // `stop` ends this one sync, also while it waits for another.
    pub async fn sync_with(
        &self,
        repo_id: &str,
        stop: &StopFlag,
    ) -> Result<(SyncState, Option<Duration>), anyhow::Error> {
        self.sync_when(repo_id, stop, |_| true).await
    }

    // Syncs only when `wanted` still holds after the wait for another sync.
    pub async fn sync_when(
        &self,
        repo_id: &str,
        stop: &StopFlag,
        wanted: impl Fn(&Repo) -> bool,
    ) -> Result<(SyncState, Option<Duration>), anyhow::Error> {
        let slot = self.slot(repo_id);
        let Some(_gate) = Self::gate(&slot, stop).await else {
            return Ok((self.state(repo_id).await?, None));
        };
        // Read under the gate: the settings may have changed while this waited.
        let repo = self.repos.get(repo_id).await?;
        self.locate(&repo).await;
        if !repo.settings.sync_on || self.stopping() || stop.is_stopped() || !wanted(&repo) {
            return Ok((self.compose(&repo), None));
        }
        // The page still hears what changed, such as an answer that is kept for later.
        if self.paused() {
            return Ok((self.publish(&repo), None));
        }
        if let Err(text) = self.repair(&repo, &slot).await {
            let outcome = RunOutcome::Failed {
                message: text.to_string(),
                needs_token: false,
                retry: RetryRule::Counted,
            };
            self.unsent
                .failed(repo_id, None, outcome.retry(), Self::now_ms());
            slot.status.lock().outcome = Some(outcome);
            NoticeKeeper::new(self).after_run(&repo);
            return Ok((self.publish(&repo), None));
        }
        let (outcome, _) = self
            .run_held(&repo, &slot, stop, PushWatch::silent(), false)
            .await;
        let retry = matches!(outcome, RunOutcome::Busy(_)).then_some(Self::BUSY_RETRY);
        Ok((self.settle(repo, &slot).await, retry))
    }

    // The gate of a repo, after any sync or answer that holds it. None when `stop` came first.
    pub async fn gate<'a>(
        slot: &'a RepoSlot,
        stop: &StopFlag,
    ) -> Option<tokio::sync::MutexGuard<'a, ()>> {
        let gate = slot.gate.lock();
        tokio::pin!(gate);
        loop {
            tokio::select! {
                biased;
                held = &mut gate => return Some(held),
                () = tokio::time::sleep(Self::LOOK) => {
                    if stop.is_stopped() {
                        return None;
                    }
                }
            }
        }
    }

    // One run. The caller holds the gate, and calls `settle` when it is done with the outcome.
    pub async fn run_held(
        &self,
        repo: &Repo,
        slot: &RepoSlot,
        stop: &StopFlag,
        watch: PushWatch,
        typed_only: bool,
    ) -> (RunOutcome, Option<SyncError>) {
        slot.status.lock().running = true;
        self.publish(repo);
        let run = SyncRun::new(self, repo.clone(), stop.clone(), watch, typed_only);
        let (outcome, fault) = run.run().await;
        let mut status = slot.status.lock();
        status.running = false;
        if outcome != RunOutcome::Stopped {
            status.outcome = Some(outcome.clone());
        }
        (outcome, fault)
    }

    // What follows a run. The caller holds the gate.
    pub async fn settle(&self, repo: Repo, slot: &RepoSlot) -> SyncState {
        let repo_id = repo.id.clone();
        let repo_id = repo_id.as_str();
        // Sync can go off, or the repo can go, while a sync runs.
        let repo = match self.repos.list().await {
            Ok(repos) => match repos.into_iter().find(|now| now.id == repo_id) {
                Some(now) => now,
                None => {
                    self.forget(repo_id);
                    return SyncState::Off;
                }
            },
            Err(_) => repo,
        };
        if !repo.settings.sync_on {
            self.unsent.remove(repo_id);
            slot.status.lock().outcome = None;
        }
        NoticeKeeper::new(self).after_run(&repo);
        self.publish(&repo)
    }

    // A version of what changed, with no contact to the server.
    pub async fn keep_version(&self, repo_id: &str, stop: &StopFlag) {
        let slot = self.slot(repo_id);
        let _gate = slot.gate.lock().await;
        let Ok(repo) = self.repos.get(repo_id).await else {
            return;
        };
        if !repo.settings.sync_on || self.paused() || self.repair(&repo, &slot).await.is_err() {
            return;
        }
        SyncRun::new(self, repo, stop.clone(), PushWatch::silent(), false)
            .keep()
            .await;
    }

    // Before the first sync of a repo in this process. A file that a stop left under a temporary
    // name would look deleted, and the sync would send that deletion. So a repair that fails
    // stops the sync, and the next sync tries it again. The same holds for a left lock file.
    pub async fn repair(&self, repo: &Repo, slot: &RepoSlot) -> Result<(), &'static str> {
        let root = PathBuf::from(&repo.root);
        if slot.repaired.load(Ordering::SeqCst) || !root.is_dir() {
            return Ok(());
        }
        let locked = self.host.is_phone()
            && self.repos.is_own(&root)
            && !self.unlocked.lock().contains(&root);
        let held = self.repos.write_lock(&repo.id).lock_owned().await;
        let folder = root.clone();
        let (named, unlocked) = tokio::task::spawn_blocking(move || {
            let _held = held;
            let unlocked = !locked || LeftLocks::remove(&folder);
            (RepoRecovery::run(&folder), unlocked)
        })
        .await
        .unwrap_or((false, true));
        if locked && unlocked {
            self.unlocked.lock().insert(root);
        }
        if !unlocked {
            return Err(StateText::LOCK_STAYS);
        }
        if !named {
            return Err(StateText::NOT_REPAIRED);
        }
        slot.repaired.store(true, Ordering::SeqCst);
        Ok(())
    }

    // Takes the answer to the open question, then syncs with it.
    pub async fn answer_deletions(
        &self,
        repo_id: &str,
        answer: DeletionAnswer,
    ) -> Result<SyncState, anyhow::Error> {
        let slot = self.slot(repo_id);
        {
            let _gate = slot.gate.lock().await;
            let repo = self.repos.get(repo_id).await?;
            let mut record = self.store.load(repo_id);
            let open = record.question.clone();
            let Some(open) = open.filter(|_| repo.settings.sync_on) else {
                return Ok(self.compose(&repo));
            };
            let paths = open.paths.into_iter();
            match answer {
                DeletionAnswer::Later => return Ok(self.compose(&repo)),
                DeletionAnswer::Remove if open.question.incoming => {
                    record.approved_in = paths.collect();
                }
                DeletionAnswer::Remove => record.approved_out = paths.collect(),
                DeletionAnswer::Keep => {
                    let paths: Vec<String> = paths.collect();
                    // The merge may run, because these files come back after it.
                    if open.question.incoming {
                        record.approved_in = paths.iter().cloned().collect();
                    }
                    record.keep.extend(paths);
                }
            }
            record.question = None;
            self.store.save(repo_id, &record);
        }
        Ok(self.sync(repo_id).await?.0)
    }

    // Tells the page, when the state or the trouble differs from what it was told last.
    pub fn publish(&self, repo: &Repo) -> SyncState {
        let state = self.compose(repo);
        let trouble = self.find_trouble(repo);
        self.note_stuck(repo, trouble.as_ref());
        let slot = self.slot(&repo.id);
        let (changed, other_trouble) = {
            let mut status = slot.status.lock();
            let changed = status.published.as_ref() != Some(&state);
            let other_trouble = status.trouble != trouble;
            status.published = Some(state.clone());
            status.trouble.clone_from(&trouble);
            (changed, other_trouble)
        };
        if changed {
            self.events.publish(AppEvent::SyncState(SyncStateChanged {
                repo_id: repo.id.clone(),
                state: state.clone(),
            }));
        }
        if other_trouble {
            self.events
                .publish(AppEvent::SyncTrouble(SyncTroubleChanged {
                    repo_id: repo.id.clone(),
                    trouble,
                }));
        }
        state
    }

    // A repo is listed when it waits for the person, or a change of it is a day old, as for the
    // notice of a phone. Only a sync that works, or sync that goes off, takes it from the list.
    fn note_stuck(&self, repo: &Repo, trouble: Option<&SyncTrouble>) {
        if !repo.settings.sync_on || self.paused() {
            self.stuck.remove(&repo.id);
            return;
        }
        let (running, outcome) = {
            let slot = self.slot(&repo.id);
            let status = slot.status.lock();
            (status.running, status.outcome.clone())
        };
        let waits = self.open_items(repo).needs_you()
            || match trouble.map(|trouble| trouble.kind) {
                None => false,
                // The sync that runs can still send the change.
                Some(TroubleKind::Old) => !running,
                Some(_) => true,
            };
        if waits {
            self.stuck.add(&repo.id, &repo.name);
        } else if outcome == Some(RunOutcome::Done) {
            self.stuck.remove(&repo.id);
        }
    }

    // The outcome of the last sync counts until the next one ends.
    pub fn find_trouble(&self, repo: &Repo) -> Option<SyncTrouble> {
        if !repo.settings.sync_on || self.paused() {
            return None;
        }
        let outcome = self.slot(&repo.id).status.lock().outcome.clone();
        TroubleFinder::find(
            outcome.as_ref(),
            &self.store.load(&repo.id),
            self.unsent.load(&repo.id).as_ref(),
            Self::now_ms(),
        )
    }

    fn compose(&self, repo: &Repo) -> SyncState {
        if !repo.settings.sync_on {
            return SyncState::Off;
        }
        let slot = self.slot(&repo.id);
        let (outcome, local) = {
            let status = slot.status.lock();
            if status.running {
                return SyncState::Running;
            }
            (status.outcome.clone(), status.local == Some(true))
        };
        match outcome {
            Some(RunOutcome::Paused(reason) | RunOutcome::Busy(reason)) => {
                SyncState::Paused { reason }
            }
            Some(RunOutcome::Failed {
                message,
                needs_token,
                ..
            }) => SyncState::Failed {
                message,
                needs_token,
            },
            outcome => {
                let record = self.open_items(repo);
                if record.needs_you() {
                    return SyncState::NeedsYou {
                        deletions: record.question.map(|open| open.question),
                        conflicts: record.conflicts,
                        author_missing: record.author_missing,
                    };
                }
                let at_ms = record.last_ok_ms;
                if outcome == Some(RunOutcome::Offline) {
                    SyncState::Offline {
                        at_ms,
                        unsent: self.unsent.load(&repo.id).map_or(0, |mark| mark.files),
                    }
                } else {
                    SyncState::Idle { at_ms, local }
                }
            }
        }
    }

    // The record, without conflicts whose second file the person already removed.
    fn open_items(&self, repo: &Repo) -> SyncRecord {
        let mut record = self.store.load(&repo.id);
        let root = Path::new(&repo.root);
        if root.is_dir() {
            record
                .conflicts
                .retain(|conflict| root.join(&conflict.other_path).exists());
        }
        record
    }
}
