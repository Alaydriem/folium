use std::cell::RefCell;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use common::errors::SyncError;
use common::structs::sync::backend::{Credentials, HelperLogin, PushResult, PushWatch, StopFlag};
use git2::{
    AutotagOption, ErrorClass, ErrorCode, FetchOptions, Oid, ProxyOptions, PushOptions,
    RemoteRedirect, Repository,
};
use parking_lot::Mutex;
use tauri_plugin_curia::curia;

use super::failure::Failure;
use super::git_network::GitNetwork;
use super::http::HttpFailure;
use super::network_watch::NetworkWatch;
use super::redactor::Redactor;
use super::remote_auth::RemoteAuth;
use super::remote_looker::RemoteLooker;
use super::repo_probe::RepoProbe;
use crate::services::sync::RemoteAddress;
use crate::services::sync::state_text::StateText;

// The remote a branch syncs with: its upstream, or `origin` under the same name.
pub(crate) struct RemoteLink {
    pub branch: String,
    pub remote: String,
    // The branch's name on the remote, as a full reference.
    pub merge_ref: String,
    // Where the last fetch put it.
    pub tracking_ref: String,
    pub has_upstream: bool,
}

impl RemoteLink {
    const LOOK_LIMIT: Duration = Duration::from_secs(20);
    // How the web client of Windows starts its words when the line fails while it sends or
    // reads. It gives them as a fault of the system.
    const CUT_OFF: [&'static str; 4] = [
        "failed to write chunk",
        "failed to write final chunk",
        "failed to write data",
        "failed to read data",
    ];
    // Matches no reference of any server.
    const NOTHING: &'static str = "refs/folium/nothing/*:refs/folium/nothing/*";

    // None when the repo has no remote to sync with.
    pub fn find(repo: &Repository) -> Result<Option<Self>, SyncError> {
        let branch = RepoProbe::branch(repo)?.ok_or(SyncError::Detached)?;
        let local = format!("refs/heads/{branch}");
        let config = repo.config().map_err(Failure::git)?;
        let remotes = repo.remotes().map_err(Failure::git)?;
        let configured = config.get_string(&format!("branch.{branch}.remote")).ok();
        let merge = config.get_string(&format!("branch.{branch}.merge")).ok();
        let has_upstream = configured.is_some() && merge.is_some();
        let known: Vec<&str> = remotes.iter().flatten().collect();
        let remote = configured
            .filter(|name| known.contains(&name.as_str()))
            .or_else(|| known.contains(&"origin").then(|| "origin".to_string()))
            .or_else(|| (known.len() == 1).then(|| known[0].to_string()));
        let Some(remote) = remote else {
            return Ok(None);
        };
        let merge_ref = merge.unwrap_or_else(|| local.clone());
        let short = merge_ref.strip_prefix("refs/heads/").unwrap_or(&merge_ref);
        let tracking_ref = format!("refs/remotes/{remote}/{short}");
        Ok(Some(Self {
            branch,
            remote,
            merge_ref,
            tracking_ref,
            has_upstream,
        }))
    }

    pub fn tracking_commit<'r>(
        &self,
        repo: &'r Repository,
    ) -> Result<Option<git2::Commit<'r>>, SyncError> {
        match repo.find_reference(&self.tracking_ref) {
            Ok(reference) => reference.peel_to_commit().map(Some).map_err(Failure::git),
            Err(e) if e.code() == ErrorCode::NotFound => Ok(None),
            Err(e) => Err(Failure::git(e)),
        }
    }

    pub fn fetch(
        &self,
        repo: &Repository,
        (credentials, helper): (&Credentials, bool),
        stop: &StopFlag,
        answered: &Arc<Mutex<Option<HelperLogin>>>,
    ) -> Result<(), SyncError> {
        let answered = answered.clone();
        let gitdir = repo.path().to_path_buf();
        let name = self.remote.clone();
        let credentials = credentials.clone();
        GitNetwork::run(stop, move |watch| {
            let repo = Repository::open(&gitdir).map_err(Failure::git)?;
            let mut remote = repo.find_remote(&name).map_err(Failure::git)?;
            let config = repo.config().map_err(Failure::git)?;
            // The helpers are named in the config, so without it none is asked.
            let config = helper.then_some(config);
            let mut callbacks = RemoteAuth::recording(&credentials, config, answered);
            watch.attach(&mut callbacks);
            let mut proxy = ProxyOptions::new();
            proxy.auto();
            let mut options = FetchOptions::new();
            // libgit2 would take the login along to another server. A redirect on the same server
            // still works.
            options.follow_redirects(RemoteRedirect::None);
            options.remote_callbacks(callbacks).proxy_options(proxy);
            remote
                .fetch::<&str>(&[], Some(&mut options), None)
                .map_err(Failure::git)
        })
    }

    // The id of the branch on the server. A download that wants nothing is a listing of the
    // branches, and unlike a plain connection it can be told to follow no redirect.
    pub fn tip(
        &self,
        repo: &Repository,
        credentials: &Credentials,
        kept: Option<&HelperLogin>,
        stop: &StopFlag,
    ) -> Result<Option<String>, SyncError> {
        let remote = repo.find_remote(&self.remote).map_err(Failure::git)?;
        let address = remote.url().unwrap_or_default();
        // An SSH server would ask a key agent, and an unreadable address could be one.
        if RemoteAddress::origin(address).is_none_or(|(scheme, _, _)| scheme == "ssh") {
            return Err(SyncError::NoQuietLogin);
        }
        if let Some(folder) = RemoteAddress::folder(address) {
            let merge_ref = self.merge_ref.clone();
            // The folder can be on a drive that does not answer.
            return GitNetwork::run_within(stop, Self::LOOK_LIMIT, move |_| {
                let tip = RemoteLooker::folder_branches(&folder)?
                    .into_iter()
                    .find(|(name, _)| *name == merge_ref)
                    .map(|(_, id)| id.to_string());
                Ok(tip)
            });
        }
        let gitdir = repo.path().to_path_buf();
        let name = self.remote.clone();
        let merge_ref = self.merge_ref.clone();
        let credentials = Self::quiet_login(address, credentials, kept);
        GitNetwork::run_within(stop, Self::LOOK_LIMIT, move |watch| {
            let repo = Repository::open(&gitdir).map_err(Failure::git)?;
            let mut remote = repo.find_remote(&name).map_err(Failure::git)?;
            let mut callbacks = RemoteAuth::quiet(&credentials);
            watch.attach(&mut callbacks);
            let mut proxy = ProxyOptions::new();
            proxy.auto();
            let mut options = FetchOptions::new();
            // libgit2 would take the login along to another server. A redirect on the same server
            // still works.
            options.follow_redirects(RemoteRedirect::None);
            options.download_tags(AutotagOption::None);
            options.remote_callbacks(callbacks).proxy_options(proxy);
            remote
                .download(&[Self::NOTHING], Some(&mut options))
                .map_err(Self::look_failure)?;
            let tip = remote
                .list()
                .map_err(Failure::git)?
                .iter()
                .find(|head| head.name() == merge_ref)
                .map(|head| head.oid().to_string());
            Ok(tip)
        })
    }

    // What a helper gave for this server, or the token, or the login in the address. A helper
    // was asked because the token was not there or was refused, so a look must not try it.
    fn quiet_login(
        address: &str,
        credentials: &Credentials,
        kept: Option<&HelperLogin>,
    ) -> Credentials {
        if let Some(kept) = kept.filter(|kept| RemoteAddress::same_server(&kept.address, address)) {
            return kept.credentials.clone();
        }
        if credentials.token.is_some() {
            return credentials.clone();
        }
        match Redactor::split(address) {
            (_, username @ Some(_), token @ Some(_)) => Credentials { username, token },
            (_, Some(user), None) if Redactor::looks_like_token(&user) => Credentials {
                username: Some(user),
                token: Some(String::new()),
            },
            _ => Credentials::default(),
        }
    }

    // Both web clients end their words for a refusal of this kind with the status.
    fn look_failure(error: git2::Error) -> SyncError {
        if [" 403", " 429"]
            .iter()
            .any(|code| error.message().ends_with(code))
        {
            return SyncError::HeldBack;
        }
        Failure::git(error)
    }

    pub fn push(
        &self,
        repo: &Repository,
        (credentials, helper): (&Credentials, bool),
        tip: &str,
        stop: &StopFlag,
        follow: &PushWatch,
    ) -> Result<PushResult, SyncError> {
        let tip = Oid::from_str(tip)
            .and_then(|id| repo.find_commit(id))
            .map_err(|_| SyncError::RepoMoved)?
            .id();
        if self.tracking_commit(repo)?.map(|c| c.id()) == Some(tip) {
            self.track(repo)?;
            return Ok(PushResult::UpToDate);
        }
        let gitdir = repo.path().to_path_buf();
        let name = self.remote.clone();
        let merge_ref = self.merge_ref.clone();
        let credentials = credentials.clone();
        let follow = follow.clone();
        let result = GitNetwork::run(stop, move |watch| {
            Self::send(
                &gitdir,
                &name,
                (tip, &merge_ref),
                (&credentials, helper),
                (watch, follow),
            )
        })?;
        if result == PushResult::Pushed {
            self.track(repo)?;
        }
        Ok(result)
    }

    fn send(
        gitdir: &Path,
        name: &str,
        (tip, merge_ref): (Oid, &str),
        (credentials, helper): (&Credentials, bool),
        (watch, follow): (&NetworkWatch, PushWatch),
    ) -> Result<PushResult, SyncError> {
        let repo = Repository::open(gitdir).map_err(Failure::git)?;
        let mut remote = repo.find_remote(name).map_err(Failure::git)?;
        // libgit2 pushes a reference, not a commit id. This one holds exactly the checked commit.
        let source = format!("refs/folium/push-{}", uuid::Uuid::new_v4());
        let mut held = repo
            .reference(&source, tip, false, "folium: push")
            .map_err(Failure::git)?;
        // No plus sign: never forced.
        let spec = format!("{source}:{merge_ref}");
        let config = repo.config().map_err(Failure::git)?;
        let refused = RefCell::new(None);
        let outcome = {
            let mut callbacks = RemoteAuth::callbacks(credentials, helper.then_some(config));
            watch.attach(&mut callbacks);
            let alive = watch.clone();
            callbacks.push_transfer_progress(move |done, total, _| {
                alive.alive();
                follow.report(done as u32, total as u32);
            });
            callbacks.push_update_reference(|_, status| {
                if let Some(status) = status {
                    *refused.borrow_mut() = Some(status.to_string());
                }
                Ok(())
            });
            let mut proxy = ProxyOptions::new();
            proxy.auto();
            let mut options = PushOptions::new();
            // libgit2 would take the login along to another server. A redirect on the same server
            // still works.
            options.follow_redirects(RemoteRedirect::None);
            options.remote_callbacks(callbacks).proxy_options(proxy);
            remote.push(&[spec], Some(&mut options))
        };
        if let Err(e) = held.delete() {
            curia::warn!("could not remove a push reference", { error: e.to_string() });
        }
        match outcome {
            Err(e) if e.code() == ErrorCode::NotFastForward => return Ok(PushResult::Rejected),
            // Both web clients, and the server that says it in words, end with the status.
            Err(e) if e.message().ends_with(" 403") => return Err(SyncError::Forbidden),
            Err(e) => return Err(Self::push_failure(e)),
            Ok(()) => {}
        }
        let Some(status) = refused.into_inner() else {
            return Ok(PushResult::Pushed);
        };
        // The words of git differ by its version when another device was first.
        let moved = [
            "non-fast-forward",
            "fetch first",
            "failed to lock",
            "cannot lock",
            "failed to update ref",
            "incorrect old value",
            "reference already exists",
        ]
        .iter()
        .any(|sign| status.contains(sign));
        if moved {
            Ok(PushResult::Rejected)
        } else {
            Err(SyncError::Git(Redactor::clean(&status)))
        }
    }

    // A server that refuses what is sent, for example for its size, is not a lost connection.
    // A line that drops during the upload is one.
    fn push_failure(error: git2::Error) -> SyncError {
        let cut_off = error.class() == ErrorClass::Os
            && Self::CUT_OFF
                .iter()
                .any(|start| error.message().starts_with(start));
        if cut_off {
            return SyncError::Network(Redactor::clean(error.message()));
        }
        let Some(refusal) = HttpFailure::of_words(&error) else {
            return Failure::git(error);
        };
        match Failure::git(refusal) {
            SyncError::Git(text) => SyncError::Git(format!("{}: {text}", StateText::NOT_SENT)),
            fault => fault,
        }
    }

    fn track(&self, repo: &Repository) -> Result<(), SyncError> {
        if self.has_upstream {
            return Ok(());
        }
        let short = self
            .tracking_ref
            .strip_prefix("refs/remotes/")
            .unwrap_or(&self.tracking_ref);
        let mut branch = repo
            .find_branch(&self.branch, git2::BranchType::Local)
            .map_err(Failure::git)?;
        branch.set_upstream(Some(short)).map_err(Failure::git)
    }
}
