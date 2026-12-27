use std::cell::RefCell;
use std::path::Path;

use common::errors::SyncError;
use common::structs::sync::backend::{Credentials, PushResult, StopFlag};
use git2::{ErrorCode, FetchOptions, Oid, ProxyOptions, PushOptions, RemoteRedirect, Repository};
use tauri_plugin_curia::curia;

use super::failure::Failure;
use super::git_network::GitNetwork;
use super::network_watch::NetworkWatch;
use super::redactor::Redactor;
use super::remote_auth::RemoteAuth;
use super::repo_probe::RepoProbe;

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
        credentials: &Credentials,
        stop: &StopFlag,
    ) -> Result<(), SyncError> {
        let gitdir = repo.path().to_path_buf();
        let name = self.remote.clone();
        let credentials = credentials.clone();
        GitNetwork::run(stop, move |watch| {
            let repo = Repository::open(&gitdir).map_err(Failure::git)?;
            let mut remote = repo.find_remote(&name).map_err(Failure::git)?;
            let config = repo.config().map_err(Failure::git)?;
            let mut callbacks = RemoteAuth::callbacks(&credentials, Some(config));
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

    pub fn push(
        &self,
        repo: &Repository,
        credentials: &Credentials,
        tip: &str,
        stop: &StopFlag,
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
        let result = GitNetwork::run(stop, move |watch| {
            Self::send(&gitdir, &name, (tip, &merge_ref), &credentials, watch)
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
        credentials: &Credentials,
        watch: &NetworkWatch,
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
            let mut callbacks = RemoteAuth::callbacks(credentials, Some(config));
            watch.attach(&mut callbacks);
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
            Err(e) => return Err(Failure::git(e)),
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
