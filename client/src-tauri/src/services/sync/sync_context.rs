use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use common::structs::sync::backend::{FileHistory, StopFlag};
use common::structs::{
    AppEvent, DeletionAnswer, Repo, RepoPath, SyncState, SyncStateChanged, SyncTrouble,
    SyncTroubleChanged,
};
use common::traits::SyncBackend;
use moka::sync::Cache;
use parking_lot::Mutex;
use tokio_util::sync::CancellationToken;

use super::notice_keeper::NoticeKeeper;
use super::repo_slot::RepoSlot;
use super::retry_rule::RetryRule;
use super::run_outcome::RunOutcome;
use super::state_text::StateText;
use super::sync_record::SyncRecord;
use super::sync_run::SyncRun;
use super::sync_store::SyncStore;
use super::trouble_finder::TroubleFinder;
use super::unsent_store::UnsentStore;
use super::{LeftLocks, SyncBackendType, SyncStep};
use crate::credentials::TokenStore;
use crate::events::EventBus;
use crate::host::SyncHostType;
use crate::services::files::{FileService, RepoRecovery};
use crate::services::links::RenameJournal;
use crate::services::repos::RepoService;
use crate::services::trash::TrashService;

// What the syncs of all repos share, and the state of each.
pub(crate) struct SyncContext {
    pub repos: Arc<RepoService>,
    pub files: Arc<FileService>,
    pub trash: Arc<TrashService>,
    pub tokens: Arc<TokenStore>,
    pub events: EventBus,
    pub shutdown: CancellationToken,
    pub host: Arc<SyncHostType>,
    // None until the app says that it has a window.
    pub on_screen: Mutex<Option<bool>>,
    pub store: SyncStore,
    pub unsent: UnsentStore,
    pub journal: RenameJournal,
    pub probe: Mutex<Option<fn(SyncStep)>>,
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
            tokens,
            events,
            shutdown,
            host,
            on_screen: Mutex::new(None),
            store: SyncStore::new(data_dir.clone()),
            journal: RenameJournal::new(&data_dir),
            unsent: UnsentStore::new(data_dir),
            probe: Mutex::new(None),
            histories: Cache::builder()
                .time_to_live(Self::HISTORY_KEPT)
                .max_capacity(Self::HISTORIES)
                .build(),
            slots: Mutex::new(HashMap::new()),
            unlocked: Mutex::new(HashSet::new()),
        }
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
        self.slot(repo_id).status.lock().outcome = None;
    }

    // With no window there is no word of it, so such a process counts as away.
    pub fn is_away(&self) -> bool {
        *self.on_screen.lock() != Some(true)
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
        let gate = slot.gate.lock();
        tokio::pin!(gate);
        let _gate = loop {
            tokio::select! {
                biased;
                held = &mut gate => break held,
                () = tokio::time::sleep(Self::LOOK) => {
                    if stop.is_stopped() {
                        return Ok((self.state(repo_id).await?, None));
                    }
                }
            }
        };
        // Read under the gate: the settings may have changed while this waited.
        let repo = self.repos.get(repo_id).await?;
        if !repo.settings.sync_on || self.stopping() || stop.is_stopped() || !wanted(&repo) {
            return Ok((self.compose(&repo), None));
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
        slot.status.lock().running = true;
        self.publish(&repo);
        let outcome = SyncRun::new(self, repo.clone(), stop.clone()).run().await;
        let retry = matches!(outcome, RunOutcome::Busy(_)).then_some(Self::BUSY_RETRY);
        {
            let mut status = slot.status.lock();
            status.running = false;
            if outcome != RunOutcome::Stopped {
                status.outcome = Some(outcome);
            }
        }
        // Sync can go off, or the repo can go, while a sync runs.
        let repo = match self.repos.list().await {
            Ok(repos) => match repos.into_iter().find(|now| now.id == repo_id) {
                Some(now) => now,
                None => {
                    self.forget(repo_id);
                    return Ok((SyncState::Off, None));
                }
            },
            Err(_) => repo,
        };
        if !repo.settings.sync_on {
            self.unsent.remove(repo_id);
            slot.status.lock().outcome = None;
        }
        NoticeKeeper::new(self).after_run(&repo);
        Ok((self.publish(&repo), retry))
    }

    // Before the first sync of a repo in this process. A file that a stop left under a temporary
    // name would look deleted, and the sync would send that deletion. So a repair that fails
    // stops the sync, and the next sync tries it again. The same holds for a left lock file.
    async fn repair(&self, repo: &Repo, slot: &RepoSlot) -> Result<(), &'static str> {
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

    // The outcome of the last sync counts until the next one ends.
    pub fn find_trouble(&self, repo: &Repo) -> Option<SyncTrouble> {
        if !repo.settings.sync_on {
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
        let outcome = {
            let status = slot.status.lock();
            if status.running {
                return SyncState::Running;
            }
            status.outcome.clone()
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
                    SyncState::Idle { at_ms }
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
