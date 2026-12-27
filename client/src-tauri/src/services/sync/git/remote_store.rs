use std::fs;
use std::path::Path;

use common::errors::SyncError;
use git2::{ConfigLevel, ErrorCode, Repository};

use super::failure::Failure;
use super::remote_link::RemoteLink;
use super::repo_probe::RepoProbe;
use crate::services::files::AtomicFile;

// Reads and writes the address in the config of a repo.
pub(crate) struct RemoteStore;

impl RemoteStore {
    const ORIGIN: &'static str = "origin";

    // The address that the repo syncs with, by the choice that sync makes. None without a remote.
    pub fn address(root: &Path, synced: Option<&str>) -> Result<Option<String>, SyncError> {
        let repo = Repository::open(root).map_err(Failure::git)?;
        let remotes = repo.remotes().map_err(Failure::git)?;
        let known: Vec<&str> = remotes.iter().flatten().collect();
        let config = repo.config().map_err(Failure::git)?;
        let branch = match synced {
            Some(branch) => Some(branch.to_string()),
            None => RepoProbe::branch(&repo)?,
        };
        let configured = branch
            .and_then(|branch| config.get_string(&format!("branch.{branch}.remote")).ok())
            .filter(|name| known.contains(&name.as_str()));
        let name = configured
            .or_else(|| {
                known
                    .contains(&Self::ORIGIN)
                    .then(|| Self::ORIGIN.to_string())
            })
            .or_else(|| (known.len() == 1).then(|| known[0].to_string()));
        let Some(name) = name else {
            return Ok(None);
        };
        let remote = repo.find_remote(&name).map_err(Failure::git)?;
        Ok(remote.url().map(str::to_string))
    }

    // Writes `origin` and makes the checked-out and the synced branch sync with it. Gives the config from before, so that
    // the caller can put it back. A write that fails changes nothing.
    pub fn set(root: &Path, address: &str, synced: Option<&str>) -> Result<Vec<u8>, SyncError> {
        let repo = Repository::open(root).map_err(Failure::git)?;
        let before = fs::read(repo.commondir().join("config")).map_err(Failure::io)?;
        if let Err(error) = Self::write(&repo, address, synced) {
            Self::restore(root, &before)?;
            return Err(error);
        }
        Ok(before)
    }

    pub fn restore(root: &Path, config: &[u8]) -> Result<(), SyncError> {
        let repo = Repository::open(root).map_err(Failure::git)?;
        let path = repo.commondir().join("config");
        if fs::read(&path).is_ok_and(|now| now == config) {
            return Ok(());
        }
        // Never a part of a config, also when the disk is full or the app is stopped.
        AtomicFile::write(&path, config).map_err(|e| SyncError::Io(e.to_string()))
    }

    // Drops what the last fetch of the synced remote found, so that the next sync reads the
    // server as it is then.
    pub fn forget_fetched_of(root: &Path) -> Result<(), SyncError> {
        let repo = Repository::open(root).map_err(Failure::git)?;
        match RemoteLink::find(&repo)? {
            Some(link) => Self::forget_fetched(&repo, &link.remote),
            None => Ok(()),
        }
    }

    fn write(repo: &Repository, address: &str, synced: Option<&str>) -> Result<(), SyncError> {
        match repo.find_remote(Self::ORIGIN) {
            Ok(_) => {
                repo.remote_set_url(Self::ORIGIN, address)
                    .map_err(Failure::git)?;
                // A second address for the push would win over the new one.
                match repo.remote_set_pushurl(Self::ORIGIN, None) {
                    Err(e) if e.code() != ErrorCode::NotFound => return Err(Failure::git(e)),
                    _ => {}
                }
            }
            Err(e) if e.code() == ErrorCode::NotFound => {
                repo.remote(Self::ORIGIN, address).map_err(Failure::git)?;
            }
            Err(e) => return Err(Failure::git(e)),
        }
        for branch in RepoProbe::branch(repo)?
            .as_deref()
            .into_iter()
            .chain(synced)
        {
            Self::use_origin(repo, branch)?;
        }
        // Last, so that a write that fails keeps what the last fetch found. What the old server
        // held says nothing about the new one.
        Self::forget_fetched(repo, Self::ORIGIN)
    }

    // A branch that syncs with another remote would not use the new address.
    fn use_origin(repo: &Repository, branch: &str) -> Result<(), SyncError> {
        let mut config = repo
            .config()
            .and_then(|config| config.open_level(ConfigLevel::Local))
            .map_err(Failure::git)?;
        let key = format!("branch.{branch}.remote");
        if config
            .get_string(&key)
            .is_ok_and(|name| name != Self::ORIGIN)
        {
            config.remove(&key).map_err(Failure::git)?;
            let _ = config.remove(&format!("branch.{branch}.merge"));
        }
        Ok(())
    }

    // A fetch makes these again.
    fn forget_fetched(repo: &Repository, remote: &str) -> Result<(), SyncError> {
        let tracking = repo
            .references_glob(&format!("refs/remotes/{remote}/*"))
            .map_err(Failure::git)?;
        for reference in tracking {
            reference
                .and_then(|mut reference| reference.delete())
                .map_err(Failure::git)?;
        }
        Ok(())
    }
}
