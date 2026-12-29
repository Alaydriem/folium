use std::path::Path;
use std::time::Duration;

use common::errors::SyncError;
use common::structs::sync::backend::{Credentials, RemoteLook, StopFlag};
use git2::{AutotagOption, FetchOptions, Oid, ProxyOptions, RemoteRedirect, Repository};

use super::failure::Failure;
use super::git_network::GitNetwork;
use super::remote_auth::RemoteAuth;
use super::repo_probe::RepoProbe;
use crate::services::sync::RemoteAddress;

// Asks a server what it holds, for a repo that has no remote yet.
pub(crate) struct RemoteLooker;

impl RemoteLooker {
    const LIMIT: Duration = Duration::from_secs(20);
    // Matches no reference of any server.
    const NOTHING: &'static str = "refs/folium/nothing/*:refs/folium/nothing/*";
    const BRANCHES: &'static str = "refs/heads/";

    pub fn look(
        repo: &Repository,
        address: &str,
        credentials: &Credentials,
        stop: &StopFlag,
    ) -> Result<RemoteLook, SyncError> {
        let branch = RepoProbe::branch(repo)?.ok_or(SyncError::Detached)?;
        let merge_ref = repo
            .config()
            .map_err(Failure::git)?
            .get_string(&format!("branch.{branch}.merge"))
            .unwrap_or_else(|_| format!("{}{branch}", Self::BRANCHES));
        let branches = match RemoteAddress::folder(address) {
            // The folder can be on a drive that does not answer.
            Some(folder) => {
                GitNetwork::run_within(stop, Self::LIMIT, move |_| Self::folder_branches(&folder))?
            }
            None => Self::branches(repo, address, credentials, stop)?,
        };
        if branches.is_empty() {
            return Ok(RemoteLook::Empty);
        }
        let own = branches
            .iter()
            .find(|(name, _)| *name == merge_ref)
            .map(|(_, id)| Self::holds(repo, *id))
            .transpose()?;
        Ok(match own {
            Some(true) => RemoteLook::Own,
            _ => RemoteLook::Other,
        })
    }

    // The folder is read as it is. git2 cannot list an empty repository on this device.
    pub(super) fn folder_branches(folder: &Path) -> Result<Vec<(String, Oid)>, SyncError> {
        let there = Repository::open(folder).map_err(|_| SyncError::NoRepoThere)?;
        let mut branches = Vec::new();
        for reference in there
            .references_glob(&format!("{}*", Self::BRANCHES))
            .map_err(Failure::git)?
        {
            let reference = reference.map_err(Failure::git)?;
            if let (Some(name), Some(id)) = (reference.name(), reference.target()) {
                branches.push((name.to_string(), id));
            }
        }
        Ok(branches)
    }

    // The remote has no name, so nothing of it goes into the config of the repo.
    fn branches(
        repo: &Repository,
        address: &str,
        credentials: &Credentials,
        stop: &StopFlag,
    ) -> Result<Vec<(String, Oid)>, SyncError> {
        let gitdir = repo.path().to_path_buf();
        let address = address.to_string();
        let credentials = credentials.clone();
        GitNetwork::run_within(stop, Self::LIMIT, move |watch| {
            let repo = Repository::open(&gitdir).map_err(Failure::git)?;
            let mut remote = repo.remote_anonymous(&address).map_err(Failure::git)?;
            // No helper is asked: what the person typed is what is tried.
            let mut callbacks = RemoteAuth::callbacks(&credentials, None);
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
                .map_err(Self::failure)?;
            let branches = remote
                .list()
                .map_err(Failure::git)?
                .iter()
                .filter(|head| head.name().starts_with(Self::BRANCHES))
                .map(|head| (head.name().to_string(), head.oid()))
                .collect();
            Ok(branches)
        })
    }

    // Whether the version is in the history of this notebook.
    fn holds(repo: &Repository, theirs: Oid) -> Result<bool, SyncError> {
        let Some(head) = RepoProbe::head_commit(repo)? else {
            return Ok(false);
        };
        // A version that is not here at all gives an error, which says no as well.
        Ok(head.id() == theirs || repo.graph_descendant_of(head.id(), theirs).unwrap_or(false))
    }

    // Nothing is written here, so "403" is a login that the server does not take.
    fn failure(error: git2::Error) -> SyncError {
        if error.message().ends_with(" 403") {
            return SyncError::Auth;
        }
        Failure::git(error)
    }
}
