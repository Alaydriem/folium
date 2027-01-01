use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

use common::errors::SyncError;
use common::structs::Repo;
use common::structs::sync::backend::{
    Author, Credentials, IncomingChanges, MergeReport, PushResult, PushWatch, ScanResult, StopFlag,
};
use common::traits::SyncBackend;
use tauri_plugin_curia::curia;

use super::backend_slot::BackendSlot;
use super::merge_step::MergeStep;
use super::open_question::OpenQuestion;
use super::quiet_login::QuietLogin;
use super::repo_files::RepoFiles;
use super::retry_rule::RetryRule;
use super::run_outcome::RunOutcome;
use super::state_text::StateText;
use super::sync_context::SyncContext;
use super::sync_record::SyncRecord;
use super::{RemoteStore, Safety, SyncStep};

// One sync of one repo: scan, check, commit, fetch, check, merge, push.
pub(crate) struct SyncRun<'a> {
    context: &'a SyncContext,
    repo: Repo,
    root: PathBuf,
    device: String,
    record: SyncRecord,
    stop: StopFlag,
    watch: PushWatch,
    // Set for a setup, which tries the token that was typed and no other login.
    typed_only: bool,
    // The change of the mark, and the time, when the files were read last.
    change: u64,
    read_ms: u64,
    // Files and commits that wait, or None before the first count.
    waiting: Option<(u32, u32)>,
    has_remote: bool,
    sent: bool,
    token_unread: bool,
}

impl<'a> SyncRun<'a> {
    const PUSH_TRIES: u32 = 3;
    // A bound for a repo that another program keeps changing.
    const ROUNDS: u32 = 8;

    pub fn new(
        context: &'a SyncContext,
        repo: Repo,
        stop: StopFlag,
        watch: PushWatch,
        typed_only: bool,
    ) -> Self {
        Self {
            context,
            root: PathBuf::from(&repo.root),
            record: context.store.load(&repo.id),
            repo,
            device: String::new(),
            stop,
            watch,
            typed_only,
            change: 0,
            read_ms: 0,
            waiting: None,
            has_remote: true,
            sent: false,
            token_unread: false,
        }
    }

    // The second value is the fault of a run that did not come to its end.
    pub async fn run(mut self) -> (RunOutcome, Option<SyncError>) {
        let done = self.steps().await;
        if matches!(done, Err(SyncError::UnrelatedHistories)) {
            self.read_again().await;
        }
        let fault = done.as_ref().err().cloned();
        let outcome = match done {
            Ok(outcome) => outcome,
            // A drive that goes away during a sync shows as any other fault.
            Err(_) if !self.root.is_dir() => RunOutcome::Paused(StateText::MISSING.to_string()),
            Err(SyncError::AuthorMissing) => {
                self.record.author_missing = true;
                RunOutcome::Done
            }
            Err(e) => {
                if matches!(e, SyncError::Auth | SyncError::Forbidden) {
                    self.context.slot(&self.repo.id).login.lock().kept = None;
                }
                // On a phone a stop is part of each day.
                if e == SyncError::Stopped {
                    curia::info!("a sync was stopped", { "repo_id": self.repo.id.clone() });
                } else {
                    curia::warn!("a sync did not finish", {
                        "repo_id": self.repo.id.clone(),
                        "error": e.to_string(),
                    });
                }
                if e == SyncError::Auth && self.token_unread {
                    Self::failed(StateText::TOKEN_UNREAD)
                } else {
                    StateText::outcome(&e)
                }
            }
        };
        self.mark(&outcome);
        self.context.store.save(&self.repo.id, &self.record);
        (outcome, fault)
    }

    // The first part of a sync alone: what changed gets its version, after the same checks.
    // The mark of unsent work stays, so the next sync sends it.
    pub async fn keep(mut self) {
        let kept = async {
            if !self.root.is_dir() {
                return Ok(());
            }
            let mut backend = BackendSlot::open(self.root.clone()).await?;
            self.prepare(&mut backend).await?;
            self.commit_local(&mut backend).await?;
            Ok::<_, SyncError>(())
        }
        .await;
        match kept {
            Ok(()) => {}
            Err(SyncError::AuthorMissing) => self.record.author_missing = true,
            Err(e) => curia::warn!("a version was not kept", {
                "repo_id": self.repo.id.clone(),
                "error": e.to_string(),
            }),
        }
        self.context.store.save(&self.repo.id, &self.record);
    }

    // The server can be emptied or repaired. What was fetched from it would then stop every
    // later sync before it reads the server again.
    async fn read_again(&self) {
        let lock = self.context.repos.write_lock(&self.repo.id);
        let held = lock.lock_owned().await;
        let root = self.root.clone();
        let forgot = tokio::task::spawn_blocking(move || {
            let _held = held;
            RemoteStore::forget_fetched_of(&root)
        })
        .await;
        if !matches!(forgot, Ok(Ok(()))) {
            curia::warn!("what was fetched stays", { "repo_id": self.repo.id.clone() });
        }
    }

    async fn steps(&mut self) -> Result<RunOutcome, SyncError> {
        if !self.root.is_dir() {
            return Ok(RunOutcome::Paused(StateText::MISSING.to_string()));
        }
        let mut backend = BackendSlot::open(self.root.clone()).await?;
        self.prepare(&mut backend).await?;
        self.context.reached(SyncStep::Started);

        let mut refused = 0;
        for _ in 0..Self::ROUNDS {
            if let Some(stop) = self.commit_local(&mut backend).await? {
                return Ok(stop);
            }
            self.context.reached(SyncStep::Committed);
            if !backend.call(|b| b.lock_state()).await?.has_remote {
                return Ok(self.succeeded());
            }
            if self.stopping() {
                return Ok(RunOutcome::Stopped);
            }
            backend.call(|b| b.fetch()).await?;
            self.keep_login(&mut backend).await?;
            self.context.reached(SyncStep::Fetched);
            if self.stopping() {
                return Ok(RunOutcome::Stopped);
            }
            match self.merge_remote(&mut backend).await? {
                MergeStep::Stop(stop) => return Ok(stop),
                MergeStep::Again => continue,
                MergeStep::Done => {}
            }
            self.context.reached(SyncStep::Merged);
            // The merge took away files that the person said to keep.
            if self.keep_missing() {
                continue;
            }
            let lock = self.context.repos.write_lock(&self.repo.id);
            let held = lock.lock().await;
            if let Some(stop) = self.ready(&mut backend).await? {
                return Ok(stop);
            }
            let outgoing = backend.call(|b| b.outgoing()).await?;
            let pending = outgoing
                .deleted
                .iter()
                .map(|d| {
                    let there = d.still_on_disk || d.path.to_path(&self.root).exists();
                    (d.path.as_str().to_string(), there)
                })
                .collect();
            if self
                .stops(&mut backend, false, pending, outgoing.tracked)
                .await?
            {
                return Ok(RunOutcome::Done);
            }
            if self.stopping() {
                return Ok(RunOutcome::Stopped);
            }
            // A slow upload must not hold back a save.
            drop(held);
            // Only the commit that was checked goes, and no later one.
            let pushed = match outgoing.tip {
                Some(tip) => {
                    let watch = self.watch.clone();
                    backend.call(move |b| b.push(&tip, &watch)).await?
                }
                None => PushResult::UpToDate,
            };
            if pushed == PushResult::Pushed {
                self.context.mark_pushed(&self.repo.id);
            }
            match pushed {
                PushResult::Pushed | PushResult::UpToDate | PushResult::NoRemote => {
                    self.context.reached(SyncStep::Pushed);
                    return Ok(self.succeeded());
                }
                PushResult::Rejected => {
                    refused += 1;
                    if refused == Self::PUSH_TRIES {
                        return Ok(Self::failed(StateText::REFUSED));
                    }
                }
            }
        }
        Ok(Self::failed(StateText::CHANGING))
    }

    // The looks use what the helper gave to a sync that the server took.
    async fn keep_login(&self, backend: &mut BackendSlot) -> Result<(), SyncError> {
        let kept = backend.call(|b| Ok(b.helper_login())).await?;
        *self.context.slot(&self.repo.id).login.lock() = QuietLogin {
            kept,
            wanted: false,
        };
        Ok(())
    }

    async fn prepare(&mut self, backend: &mut BackendSlot) -> Result<(), SyncError> {
        let settings = self
            .context
            .repos
            .app_settings()
            .await
            .map_err(|e| SyncError::Io(e.to_string()))?;
        let token = self.context.tokens.get(&self.repo.id).unwrap_or_else(|e| {
            curia::warn!("could not read a token", {
                "repo_id": self.repo.id.clone(),
                "error": e.to_string(),
            });
            self.token_unread = true;
            None
        });
        self.device = settings.device_name;
        let author = settings
            .author_name
            .zip(settings.author_email)
            .map(|(name, email)| Author { name, email });
        let stop = self.stop.clone();
        let typed_only = self.typed_only;
        backend
            .call(move |b| {
                if typed_only {
                    b.ask_no_helper();
                }
                b.set_stop(stop);
                b.set_author(author);
                b.set_credentials(Credentials {
                    username: None,
                    token,
                });
                Ok(())
            })
            .await
    }

    fn stopping(&self) -> bool {
        self.stop.is_stopped() || self.context.stopping()
    }

    // Why nothing may be written now, or None.
    async fn ready(&mut self, backend: &mut BackendSlot) -> Result<Option<RunOutcome>, SyncError> {
        let state = backend.call(|b| b.lock_state()).await?;
        self.has_remote = state.has_remote;
        self.context.slot(&self.repo.id).status.lock().local = Some(!state.has_remote);
        if let Some(busy) = state.busy {
            return Ok(Some(RunOutcome::Busy(StateText::busy(busy))));
        }
        let Some(wanted) = &self.repo.settings.sync_branch else {
            let text = StateText::NO_BRANCH_KNOWN.to_string();
            return Ok(Some(RunOutcome::Paused(text)));
        };
        Ok(match &state.branch {
            Some(current) if current == wanted => None,
            Some(current) => Some(RunOutcome::Paused(StateText::other_branch(current, wanted))),
            None => Some(RunOutcome::Paused(StateText::detached(wanted))),
        })
    }

    // Scan, safety check and commit, under one hold of the write lock.
    async fn commit_local(
        &mut self,
        backend: &mut BackendSlot,
    ) -> Result<Option<RunOutcome>, SyncError> {
        // A count of an earlier round says nothing about the files of this one.
        self.waiting = None;
        // What was published before this sync is marked now. Before the lock, so that a save
        // does not wait for it.
        self.context.read_notes.settle().await;
        let lock = self.context.repos.write_lock(&self.repo.id);
        let _held = lock.lock().await;
        if let Some(stop) = self.ready(backend).await? {
            return Ok(Some(stop));
        }
        self.change = self
            .context
            .unsent
            .load(&self.repo.id)
            .map_or(0, |mark| mark.change);
        self.read_ms = SyncContext::now_ms();
        // Before the scan, so that the scan sees the change behind each of these marks.
        let outside = self.context.read_notes.uncommitted(&self.repo.id).await;
        let mut scan = self.scan(backend).await?;
        self.context.reached(SyncStep::Scanned);
        if self.holds_no_file(&scan) {
            return Ok(Some(RunOutcome::Paused(StateText::EMPTY.to_string())));
        }
        if !self.record.keep.is_empty() && self.put_back(backend).await? {
            scan = self.scan(backend).await?;
        }

        // What a push would send: commits that wait, and what this commit adds to them.
        let outgoing = backend.call(|b| b.outgoing()).await?;
        let back: BTreeSet<&str> = scan
            .added
            .iter()
            .chain(&scan.modified)
            .chain(scan.renamed.iter().map(|r| &r.to))
            .map(|path| path.as_str())
            .collect();
        let pending: BTreeMap<String, bool> = outgoing
            .deleted
            .iter()
            .chain(&scan.deleted)
            .filter(|d| !back.contains(d.path.as_str()))
            .map(|d| {
                let there = d.still_on_disk || d.path.to_path(&self.root).exists();
                (d.path.as_str().to_string(), there)
            })
            .collect();
        self.waiting = Some((Self::count(&scan, &outgoing), outgoing.commits));
        let tracked = scan.tracked.max(outgoing.tracked);
        if self.stops(backend, false, pending, tracked).await? {
            return Ok(Some(RunOutcome::Done));
        }

        if self.stopping() {
            return Ok(Some(RunOutcome::Stopped));
        }
        let message = self.repo.settings.commit_message.clone();
        let device = self.device.clone();
        let named = outside.clone();
        backend
            .call(move |b| b.commit(&message, &device, &named))
            .await?;
        self.end_marks(outside, &scan).await;
        self.record.author_missing = false;
        self.end_keep(backend).await?;
        Ok(None)
    }

    // The commit holds these files, or they no longer differ from the last one. A file that the
    // scan left out keeps its mark.
    async fn end_marks(&self, mut marked: Vec<String>, scan: &ScanResult) {
        marked.retain(|path| {
            !scan.skipped.iter().any(|skipped| {
                // A skipped folder leaves out all that is in it.
                path.strip_prefix(&skipped.path)
                    .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
            })
        });
        self.context
            .read_notes
            .committed(&self.repo.id, &marked)
            .await;
    }

    // Safety check and merge, under one hold of the write lock.
    async fn merge_remote(&mut self, backend: &mut BackendSlot) -> Result<MergeStep, SyncError> {
        // A save that is not heard yet must not be taken for the text that the merge writes.
        self.context.read_notes.settle().await;
        let lock = self.context.repos.write_lock(&self.repo.id);
        let _held = lock.lock().await;
        if let Some(stop) = self.ready(backend).await? {
            return Ok(MergeStep::Stop(stop));
        }
        let incoming = backend.call(|b| b.incoming()).await?;
        // A file that is gone here already is not deleted a second time.
        let pending = incoming
            .deleted
            .iter()
            .filter(|d| d.path.to_path(&self.root).exists())
            .map(|d| (d.path.as_str().to_string(), d.still_on_disk))
            .collect();
        if self.stops(backend, true, pending, incoming.tracked).await? {
            return Ok(MergeStep::Stop(RunOutcome::Done));
        }

        let device = self.device.clone();
        // Only the commit that was checked comes in, and no later one.
        let Some(tip) = incoming.tip else {
            return Ok(MergeStep::Done);
        };
        let report = backend.call(move |b| b.merge(&device, &tip)).await?;
        let again = !report.blocked.is_empty() && report.commit.is_none();
        self.take_in(report).await;
        if again {
            return Ok(MergeStep::Again);
        }
        Ok(MergeStep::Done)
    }

    // A scan first finishes a merge that stopped, which writes files and can find conflicts.
    async fn scan(&mut self, backend: &mut BackendSlot) -> Result<ScanResult, SyncError> {
        let mut scan = backend.call(|b| b.scan()).await?;
        self.take_in(std::mem::take(&mut scan.recovered)).await;
        Ok(scan)
    }

    // Tells the watcher and the page what a merge wrote, and keeps its conflicts.
    async fn take_in(&mut self, report: MergeReport) {
        // A name that this system cannot hold stays in git and is not an error.
        if !report.skipped.is_empty() {
            curia::info!("some incoming files were not written here", {
                "repo_id": self.repo.id.clone(),
                "count": report.skipped.len(),
            });
        }
        // Before the event of the sync, which would else take the new text for the one read.
        if !report.outside.is_empty() {
            self.context
                .read_notes
                .arrived(&self.repo.id, &report.outside)
                .await;
        }
        let written: Vec<String> = report
            .updated
            .iter()
            .chain(&report.removed)
            .map(|path| path.to_string())
            .chain(report.conflicts.iter().map(|c| c.other_path.clone()))
            .collect();
        if !written.is_empty() {
            self.context.files.announce_sync(&self.repo.id, written);
        }
        if !report.conflicts.is_empty() {
            self.record.conflicts.extend(report.conflicts);
            self.context.store.save(&self.repo.id, &self.record);
        }
    }

    // Whether these deletions need an answer. An answer holds only for the files it was about.
    async fn stops(
        &mut self,
        backend: &mut BackendSlot,
        incoming: bool,
        pending: BTreeMap<String, bool>,
        tracked: u32,
    ) -> Result<bool, SyncError> {
        let approved = if incoming {
            &mut self.record.approved_in
        } else {
            &mut self.record.approved_out
        };
        approved.retain(|path| pending.contains_key(path));
        let answered = pending.keys().all(|path| approved.contains(path));
        let asked = self
            .record
            .question
            .as_ref()
            .is_some_and(|open| open.question.incoming == incoming);
        if answered
            || !Safety::stops(
                pending.len(),
                tracked as usize,
                self.repo.settings.deletion_limit,
            )
        {
            if asked {
                self.record.question = None;
            }
            return Ok(false);
        }
        // A question that was shown stays as it is until it is answered.
        if !asked {
            let hidden = if pending.values().any(|there| *there) {
                backend.call(|b| b.hidden()).await?
            } else {
                Vec::new()
            };
            self.record.question = Some(OpenQuestion::new(incoming, &pending, &hidden));
        }
        Ok(true)
    }

    // An empty folder is a drive or a copy that is not ready, not a wish to delete everything.
    fn holds_no_file(&self, scan: &ScanResult) -> bool {
        if scan.tracked == 0 || scan.deleted.len() < scan.tracked as usize {
            return false;
        }
        std::fs::read_dir(&self.root).is_ok_and(|entries| {
            entries
                .filter_map(Result::ok)
                .all(|entry| entry.file_name() == ".git")
        })
    }

    async fn put_back(&mut self, backend: &mut BackendSlot) -> Result<bool, SyncError> {
        let files = RepoFiles::new(
            self.repo.id.clone(),
            self.root.clone(),
            self.context.repos.disk(),
        );
        let mut keep = std::mem::take(&mut self.record.keep);
        let (keep, changed) = backend
            .call(move |b| {
                let changed = files.keep(b, &mut keep);
                Ok((keep, changed))
            })
            .await?;
        self.record.keep = keep;
        let changed = changed.map_err(|e| SyncError::Io(e.to_string()))?;
        if changed.is_empty() {
            return Ok(false);
        }
        self.context.files.announce_sync(&self.repo.id, changed);
        Ok(true)
    }

    // A keep is done when its files are committed and no merge is left that would take them.
    // A later deletion of one of them is a wish of its own.
    async fn end_keep(&mut self, backend: &mut BackendSlot) -> Result<(), SyncError> {
        if self.record.keep.is_empty() || self.keep_missing() {
            return Ok(());
        }
        let incoming = backend.call(|b| b.incoming()).await?;
        let coming = incoming
            .deleted
            .iter()
            .any(|d| self.record.keep.contains(d.path.as_str()));
        if !coming {
            self.record.keep.clear();
            self.record.approved_in.clear();
        }
        Ok(())
    }

    fn keep_missing(&self) -> bool {
        self.record
            .keep
            .iter()
            .any(|path| !self.root.join(path).exists())
    }

    fn succeeded(&mut self) -> RunOutcome {
        self.record.succeeded(SyncContext::now_ms());
        self.sent = true;
        RunOutcome::Done
    }

    fn failed(message: &str) -> RunOutcome {
        RunOutcome::Failed {
            message: message.to_string(),
            needs_token: false,
            retry: RetryRule::Later,
        }
    }

    fn mark(&self, outcome: &RunOutcome) {
        let (unsent, id) = (&self.context.unsent, &self.repo.id);
        if !self.has_remote {
            unsent.remove(id);
        } else if self.sent {
            unsent.sent(id, self.change, self.read_ms);
        } else if self.waiting != Some((0, 0)) || !unsent.nothing_waits(id, self.change) {
            let files = self.waiting.map(|(files, _)| files);
            unsent.failed(id, files, outcome.retry(), SyncContext::now_ms());
        }
    }

    // The different files that a push would change, with the ones that no commit holds yet.
    fn count(scan: &ScanResult, outgoing: &IncomingChanges) -> u32 {
        let scanned = scan
            .added
            .iter()
            .chain(&scan.modified)
            .chain(scan.deleted.iter().map(|d| &d.path))
            .chain(scan.renamed.iter().map(|r| &r.to));
        let committed = outgoing
            .added
            .iter()
            .chain(&outgoing.modified)
            .chain(outgoing.deleted.iter().map(|d| &d.path))
            .chain(outgoing.renamed.iter().map(|r| &r.to));
        let files: BTreeSet<&str> = scanned.chain(committed).map(|path| path.as_str()).collect();
        files.len() as u32
    }
}
