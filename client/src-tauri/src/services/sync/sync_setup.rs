use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use common::errors::SyncError;
use common::request::ConnectSync;
use common::structs::sync::backend::{Credentials, PushWatch, RemoteLook, StopFlag};
use common::structs::{Repo, SetupFailure, SetupOutcome, SetupPhase};
use common::traits::SyncBackend;
use parking_lot::Mutex;
use tauri_plugin_curia::curia;

use super::RemoteAddress;
use super::backend_slot::BackendSlot;
use super::git::RemoteAuth;
use super::quiet_login::QuietLogin;
use super::repo_slot::RepoSlot;
use super::run_outcome::RunOutcome;
use super::setup_meter::SetupMeter;
use super::setup_ticket::SetupTicket;
use super::sync_context::SyncContext;
use super::sync_record::SyncRecord;
use super::workers::Workers;
use crate::services::repos::BeforeSync;

// Connects a repo that is only on this device to a server. The server is asked before anything
// is saved, and a setup that fails or is canceled leaves no address and no token.
pub(crate) struct SyncSetup {
    context: Arc<SyncContext>,
    workers: Arc<Workers>,
    // The repos that connect now, each with its stop.
    running: Mutex<HashMap<String, StopFlag>>,
}

impl SyncSetup {
    const RUNNING: &'static str = "Folium sets up sync for this notebook already.";
    const CONNECTED: &'static str = "This notebook has an address already.";
    const PAUSED: &'static str =
        "Sync is turned off on this device. Turn it on in the settings, then try again.";
    const NO_ADDRESS: &'static str = "Type the address of the repository.";
    const PHONE: &'static str = "Use an address that starts with https://.";
    const SCHEME: &'static str = "Use an address that starts with https://, ssh:// or git@.";
    const IN_THE_CLEAR: &'static str =
        "Folium sends an access token only to an address that starts with https://.";
    const MOVED: &'static str =
        "The server sends this address on to another one. Paste that address.";
    const MISSING: &'static str =
        "The notebook folder is not there. Connect its drive or put the folder back.";
    const DETACHED: &'static str = "No branch is checked out in this notebook. Check one out in \
         your git program, then try again.";
    const OTHER_BRANCH: &'static str = "This notebook is on another branch than the one it \
         syncs. Switch back in your git program, then try again.";
    const BUSY: &'static str =
        "Another program is working in this notebook. Finish there, then try again.";
    const NOT_REPAIRED: &'static str = "A file of this notebook is held by an earlier stop. \
         Close other programs that use it, then try again.";
    const NOT_READ: &'static str = "Folium cannot read this notebook. The log holds the details.";
    const NOT_SAVED: &'static str =
        "Folium could not save the address and the token on this device.";
    const NOT_ASKED: &'static str = "Folium could not ask the server. Try again.";
    const NOT_TAKEN: &'static str = "The server did not take the notebook. Try again.";

    pub fn new(context: Arc<SyncContext>, workers: Arc<Workers>) -> Self {
        Self {
            context,
            workers,
            running: Mutex::default(),
        }
    }

    pub fn cancel(&self, repo_id: &str) {
        if let Some(stop) = self.running.lock().get(repo_id) {
            stop.stop();
        }
    }

    pub async fn connect(&self, request: ConnectSync) -> Result<SetupOutcome, anyhow::Error> {
        let ConnectSync {
            repo_id,
            address,
            token,
        } = request;
        let Some(ticket) = SetupTicket::take(&self.running, &repo_id) else {
            anyhow::bail!(Self::RUNNING);
        };
        let stop = ticket.stop();
        if self.context.paused() {
            anyhow::bail!(Self::PAUSED);
        }
        let repo = self.context.repos.get(&repo_id).await?;
        // A pasted token often ends with a line break.
        let token = token
            .map(|token| token.trim().to_string())
            .filter(|token| !token.is_empty());
        let address = match self.read(&address, token.is_some()) {
            Ok(address) => address,
            Err(message) => return Ok(Self::failed(SetupFailure::Address { message })),
        };
        let root = PathBuf::from(&repo.root);
        if !root.is_dir() {
            return Ok(Self::other(Self::MISSING));
        }
        if self.context.repos.address(&repo_id).await?.is_some() {
            anyhow::bail!(Self::CONNECTED);
        }

        let meter = Arc::new(SetupMeter::new(
            self.context.events.clone(),
            repo_id.clone(),
        ));
        meter.report(SetupPhase::Reaching, 0, 0);
        match self.look(&root, &address, token.clone(), &stop).await {
            Ok(RemoteLook::Empty | RemoteLook::Own) => {}
            Ok(RemoteLook::Other) => return Ok(Self::failed(SetupFailure::Occupied)),
            Err(SyncError::Stopped) => return Ok(SetupOutcome::Stopped),
            Err(SyncError::Detached) => return Ok(Self::other(Self::DETACHED)),
            Err(e) => {
                let failure = Self::failure(&e, &address, token.is_none());
                // The others say what was wrong. A text of the network can name the server.
                if matches!(failure, SetupFailure::Other { .. }) {
                    curia::warn!("a server could not be asked", {
                        "repo_id": repo_id,
                        "kind": Self::kind(&e),
                    });
                }
                return Ok(Self::failed(failure));
            }
        }
        meter.report(SetupPhase::Accepted, 0, 0);

        let slot = self.context.slot(&repo_id);
        let Some(gate) = SyncContext::gate(&slot, &stop).await else {
            return Ok(SetupOutcome::Stopped);
        };
        let repo = self.context.repos.get(&repo_id).await?;
        if self.context.repair(&repo, &slot).await.is_err() {
            return Ok(Self::other(Self::NOT_REPAIRED));
        }
        // Read under the gate, so that no sync of Folium counts as another program.
        if let Err(text) = Self::ready(&root, &repo).await {
            return Ok(Self::other(text));
        }
        if stop.is_stopped() {
            return Ok(SetupOutcome::Stopped);
        }
        let outcome = self
            .send(&slot, &repo_id, &address, token, &stop, meter)
            .await;
        drop(gate);
        self.workers.refresh(&repo_id).await;
        outcome
    }

    // Saves the address and the token, then syncs. The caller holds the gate of the repo.
    async fn send(
        &self,
        slot: &RepoSlot,
        repo_id: &str,
        address: &str,
        token: Option<String>,
        stop: &StopFlag,
        meter: Arc<SetupMeter>,
    ) -> Result<SetupOutcome, anyhow::Error> {
        let record = self.context.store.load(repo_id);
        let saved = self
            .context
            .repos
            .connect(repo_id, address, token.as_deref())
            .await;
        let before = match saved {
            Ok(before) => before,
            // The error can name a folder, so it stays out of the log.
            Err(_) => {
                curia::warn!("an address was not saved", { "repo_id": repo_id });
                return Ok(Self::other(Self::NOT_SAVED));
            }
        };
        self.context.new_address(repo_id);
        // The mark stays when the app ends during the send, so a later start sends.
        self.context.changed(repo_id).await;
        let repo = match self.context.repos.get(repo_id).await {
            Ok(repo) => repo,
            Err(e) => {
                self.take_back(slot, repo_id, before, &record).await;
                return Err(e);
            }
        };
        meter.report(SetupPhase::Sending, 0, 0);
        let theirs = meter.clone();
        let watch = PushWatch::new(move |done, total| {
            theirs.report(SetupPhase::Sending, done, total);
        });
        let (run, fault) = self
            .context
            .run_held(&repo, slot, stop, watch, token.is_some())
            .await;
        meter.finish();
        // Set only by a run that came to its end, because a new address clears it.
        let sent = self.context.store.load(repo_id).last_ok_ms.is_some();
        let outcome = if sent {
            SetupOutcome::Done
        } else if stop.is_stopped() {
            SetupOutcome::Stopped
        } else {
            Self::unsent(run, fault, address, token.is_none())
        };
        if matches!(outcome, SetupOutcome::Stopped | SetupOutcome::Failed { .. }) {
            self.take_back(slot, repo_id, before, &record).await;
        }
        self.context.settle(repo, slot).await;
        Ok(outcome)
    }

    // What a run that sent nothing means, when the person did not cancel.
    fn unsent(
        run: RunOutcome,
        fault: Option<SyncError>,
        address: &str,
        missing: bool,
    ) -> SetupOutcome {
        match run {
            RunOutcome::Failed { .. } => {
                match fault.map(|fault| Self::failure(&fault, address, missing)) {
                    // The server was asked by now, so a fault with no name is its refusal.
                    None | Some(SetupFailure::Other { .. }) => Self::other(Self::NOT_TAKEN),
                    Some(failure) => Self::failed(failure),
                }
            }
            // The text says what is wrong with the notebook and what to do.
            RunOutcome::Paused(text) => Self::other(&text),
            // The server took both. It is the app that ends, the line, another program, or a
            // question that the person has to answer first.
            RunOutcome::Stopped | RunOutcome::Offline | RunOutcome::Busy(_) | RunOutcome::Done => {
                SetupOutcome::SendsLater
            }
        }
    }

    async fn take_back(
        &self,
        slot: &RepoSlot,
        repo_id: &str,
        before: BeforeSync,
        record: &SyncRecord,
    ) {
        if self
            .context
            .repos
            .disconnect(repo_id, before)
            .await
            .is_err()
        {
            curia::warn!("an address was not taken back", { "repo_id": repo_id });
        }
        self.context.store.save(repo_id, record);
        self.context.unsent.remove(repo_id);
        self.context.stuck.remove(repo_id);
        {
            let mut status = slot.status.lock();
            status.outcome = None;
            status.local = Some(true);
        }
        *slot.login.lock() = QuietLogin::default();
    }

    // The address in the form that is saved, or what is wrong with it. No text repeats it.
    fn read(&self, address: &str, with_token: bool) -> Result<String, String> {
        if address.trim().is_empty() {
            return Err(Self::NO_ADDRESS.to_string());
        }
        let address = RemoteAddress::check(address).map_err(|e| e.to_string())?;
        let phone = self.context.host.is_phone();
        // A phone has no SSH.
        if phone && Self::is_ssh(&address) {
            return Err(Self::PHONE.to_string());
        }
        if Self::names_nothing(&address) {
            let text = if phone { Self::PHONE } else { Self::SCHEME };
            return Err(text.to_string());
        }
        if with_token && !RemoteAuth::may_send_secret(&address) {
            return Err(Self::IN_THE_CLEAR.to_string());
        }
        Ok(address)
    }

    // Why the notebook cannot sync as it is now.
    async fn ready(root: &Path, repo: &Repo) -> Result<(), &'static str> {
        let state = async {
            let mut backend = BackendSlot::open(root.to_path_buf()).await?;
            backend.call(|b| b.lock_state()).await
        }
        .await
        .map_err(|_| Self::NOT_READ)?;
        if state.busy.is_some() {
            return Err(Self::BUSY);
        }
        let Some(branch) = state.branch else {
            return Err(Self::DETACHED);
        };
        match &repo.settings.sync_branch {
            Some(wanted) if repo.settings.sync_on && *wanted != branch => Err(Self::OTHER_BRANCH),
            _ => Ok(()),
        }
    }

    async fn look(
        &self,
        root: &Path,
        address: &str,
        token: Option<String>,
        stop: &StopFlag,
    ) -> Result<RemoteLook, SyncError> {
        let mut backend = BackendSlot::open(root.to_path_buf()).await?;
        let (address, stop) = (address.to_string(), stop.clone());
        backend
            .call(move |b| {
                b.set_stop(stop);
                b.set_credentials(Credentials {
                    username: None,
                    token,
                });
                b.look(&address)
            })
            .await
    }

    fn failure(error: &SyncError, address: &str, missing: bool) -> SetupFailure {
        let other = |message: &str| SetupFailure::Other {
            message: message.to_string(),
        };
        match error {
            SyncError::Auth | SyncError::Forbidden if Self::is_ssh(address) => SetupFailure::Key,
            SyncError::Auth => SetupFailure::Token { missing },
            SyncError::Forbidden => SetupFailure::Token { missing: false },
            SyncError::Network(_) | SyncError::HeldBack => {
                match RemoteAddress::origin(address).filter(|(_, host, _)| !host.is_empty()) {
                    Some((_, host, _)) => SetupFailure::Unreachable { host },
                    // A path on this device has no server that could be away.
                    None => SetupFailure::NoRepository,
                }
            }
            SyncError::NoRepoThere => SetupFailure::NoRepository,
            SyncError::Certificate(_) => SetupFailure::Certificate,
            SyncError::UnrelatedHistories => SetupFailure::Occupied,
            SyncError::Git(text) if text.contains("another address") => SetupFailure::Address {
                message: Self::MOVED.to_string(),
            },
            _ => other(Self::NOT_ASKED),
        }
    }

    // A path on this device with no folder there, such as an address typed with no scheme.
    fn names_nothing(address: &str) -> bool {
        RemoteAddress::folder(address).is_some_and(|folder| !folder.is_dir())
    }

    // For the log, where the text of a fault could name the server or a folder.
    fn kind(error: &SyncError) -> &'static str {
        match error {
            SyncError::Git(_) => "git",
            SyncError::Io(_) => "file",
            SyncError::NotARepo => "not a repo",
            _ => "other",
        }
    }

    fn is_ssh(address: &str) -> bool {
        RemoteAddress::origin(address).is_some_and(|(scheme, _, _)| scheme == "ssh")
    }

    fn failed(failure: SetupFailure) -> SetupOutcome {
        SetupOutcome::Failed { failure }
    }

    fn other(message: &str) -> SetupOutcome {
        Self::failed(SetupFailure::Other {
            message: message.to_string(),
        })
    }
}
