use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

use common::errors::SyncError;
use common::structs::ClonePhase;
use common::structs::sync::backend::{CloneStep, CloneWatch, Credentials};
use git2::build::{CheckoutBuilder, RepoBuilder};
use git2::{FetchOptions, ProxyOptions, RemoteRedirect, Repository};

use super::failure::Failure;
use super::git_network::GitNetwork;
use super::long_paths::LongPaths;
use super::redactor::Redactor;
use super::remote_auth::RemoteAuth;
use super::repo_probe::RepoProbe;
use super::tree_entries::TreeEntries;
use super::workdir::Workdir;
use crate::services::repos::RepoService;

// Makes a new repo from a remote one.
pub(crate) struct Cloner;

impl Cloner {
    const MOVE_TRIES: u32 = 20;
    const MOVE_WAIT: Duration = Duration::from_millis(100);

    // Returns the credentials to keep: a password in the address is moved into them.
    pub fn run(
        url: &str,
        root: &Path,
        mut credentials: Credentials,
        watch: &CloneWatch,
        branch: Option<&str>,
    ) -> Result<(Repository, Credentials), SyncError> {
        let existed = root.exists();
        if existed && fs::read_dir(root).map_err(Failure::io)?.next().is_some() {
            return Err(SyncError::NotEmpty);
        }
        // A password in the address would end up in the git config.
        let (bare, user, password) = Redactor::split(url);
        let url = match (user, password) {
            (user, Some(password)) => {
                credentials.username = credentials.username.or(user);
                credentials.token = credentials.token.or(Some(password));
                bare
            }
            (Some(user), None) if Redactor::looks_like_token(&user) => {
                credentials.token = credentials.token.or(Some(user));
                bare
            }
            _ => url.to_string(),
        };
        let place = Self::real_place(root)?;
        Self::build(&url, &place, &credentials, watch, branch)?;
        let repo = Repository::open(root).map_err(Failure::git)?;
        LongPaths::use_if_present(&repo)?;
        Ok((repo, credentials))
    }

    // A chosen folder that is a link stays one: the clone goes where it points.
    fn real_place(root: &Path) -> Result<PathBuf, SyncError> {
        if !fs::symlink_metadata(root).is_ok_and(|found| found.is_symlink()) {
            return Ok(root.to_path_buf());
        }
        let target = fs::read_link(root).map_err(Failure::io)?;
        Ok(root
            .parent()
            .map_or(target.clone(), |parent| parent.join(&target)))
    }

    // The repo is built and its files are written beside its place, and it is moved in when it is
    // whole. A clone that is cut off at any time leaves no repo at the chosen place.
    fn build(
        url: &str,
        root: &Path,
        credentials: &Credentials,
        watch: &CloneWatch,
        branch: Option<&str>,
    ) -> Result<(), SyncError> {
        let parent = root
            .parent()
            .ok_or_else(|| SyncError::Io("the folder has no parent".to_string()))?;
        fs::create_dir_all(parent).map_err(Failure::io)?;
        let staging = parent.join(format!("{}{}", RepoService::STAGING, uuid::Uuid::new_v4()));
        let built = Self::fetch(url, &staging, credentials, watch)
            .and_then(|()| match branch {
                Some(branch) => Self::take_branch(&staging, branch),
                None => Ok(()),
            })
            .and_then(|()| Self::check_out(&staging, watch))
            .and_then(|()| {
                // The files cannot be stopped while they are written, so a stop counts here.
                if GitNetwork::is_stopped() || watch.stop.is_stopped() {
                    return Err(SyncError::Stopped);
                }
                Self::move_in(&staging, root)
            });
        if built.is_err() {
            // A call that was left behind may still hold files here; then they stay.
            let _ = fs::remove_dir_all(&staging);
        }
        built
    }

    // Only an empty folder gives way, so a file that the person put there stays. A virus scan or
    // a file browser can hold a folder for a moment.
    fn move_in(staging: &Path, root: &Path) -> Result<(), SyncError> {
        let existed = root.exists();
        let mut tries = 0;
        loop {
            let moved = match fs::remove_dir(root) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
                _ => fs::rename(staging, root),
            };
            let Err(error) = moved else {
                return Ok(());
            };
            let full = fs::read_dir(root).is_ok_and(|mut entries| entries.next().is_some());
            tries += 1;
            if full || tries == Self::MOVE_TRIES {
                if existed {
                    let _ = fs::create_dir(root);
                }
                return Err(if full {
                    SyncError::NotEmpty
                } else {
                    SyncError::Io(format!(
                        "Folium could not move the clone into the chosen folder. Close programs \
                         that use it and try again ({error})"
                    ))
                });
            }
            thread::sleep(Self::MOVE_WAIT);
        }
    }

    fn fetch(
        url: &str,
        staging: &Path,
        credentials: &Credentials,
        progress: &CloneWatch,
    ) -> Result<(), SyncError> {
        let (from, into) = (url.to_string(), staging.to_path_buf());
        let credentials = credentials.clone();
        let theirs = progress.clone();
        GitNetwork::run(&progress.stop, move |watch| {
            let mut callbacks =
                RemoteAuth::callbacks(&credentials, git2::Config::open_default().ok());
            watch.attach(&mut callbacks);
            let alive = watch.clone();
            callbacks.transfer_progress(move |stats| {
                Self::report(&theirs, &stats);
                alive.alive()
            });
            let mut proxy = ProxyOptions::new();
            proxy.auto();
            let mut fetch = FetchOptions::new();
            // libgit2 would take the login along to another server. A redirect on the same server
            // still works.
            fetch.follow_redirects(RemoteRedirect::None);
            fetch.remote_callbacks(callbacks).proxy_options(proxy);
            // The files come after the long path setting is in place.
            let mut none = CheckoutBuilder::new();
            none.dry_run();
            let cloned = RepoBuilder::new()
                .fetch_options(fetch)
                .with_checkout(none)
                .clone(&from, &into)
                .map(drop)
                .map_err(Failure::git);
            // A call that was stopped or left behind clears its own folder when it ends.
            if !watch.alive() {
                let _ = fs::remove_dir_all(&into);
            }
            cloned
        })
    }

    // The objects come first, then libgit2 works out the ones that were sent as differences.
    fn report(watch: &CloneWatch, stats: &git2::Progress<'_>) {
        let bytes = stats.received_bytes() as u64;
        let step = |phase, done: usize, total: usize| CloneStep {
            phase,
            done: done as u32,
            total: total as u32,
            bytes,
        };
        let (done, total) = (stats.received_objects(), stats.total_objects());
        watch.report(step(ClonePhase::Receiving, done, total));
        if done == total && stats.total_deltas() > 0 {
            watch.report(step(
                ClonePhase::Unpacking,
                stats.indexed_deltas(),
                stats.total_deltas(),
            ));
        }
    }

    // Makes `branch` the one that the check out writes. A branch that the server does not have
    // changes nothing.
    fn take_branch(root: &Path, branch: &str) -> Result<(), SyncError> {
        // `HEAD` or `-x` names no branch, though the server has a ref of the first name.
        if !git2::Branch::name_is_valid(branch).unwrap_or(false) {
            return Ok(());
        }
        let repo = Repository::open(root).map_err(Failure::git)?;
        if RepoProbe::branch(&repo)?.as_deref() == Some(branch) {
            return Ok(());
        }
        let Ok(theirs) = repo.find_reference(&format!("refs/remotes/origin/{branch}")) else {
            return Ok(());
        };
        let commit = theirs.peel_to_commit().map_err(Failure::git)?;
        repo.branch(branch, &commit, false)
            .and_then(|mut local| local.set_upstream(Some(&format!("origin/{branch}"))))
            .and_then(|()| repo.set_head(&format!("refs/heads/{branch}")))
            .map_err(Failure::git)
    }

    // The repo is closed again when this returns, so that its folder can move.
    fn check_out(root: &Path, watch: &CloneWatch) -> Result<(), SyncError> {
        let repo = Repository::open(root).map_err(Failure::git)?;
        LongPaths::prepare(&repo)?;
        if let Some(head) = RepoProbe::head_commit(&repo)? {
            let tree = head.tree().map_err(Failure::git)?;
            let files = TreeEntries::list(&tree)?;
            let mut checkout = CheckoutBuilder::new();
            checkout.force();
            let watch = watch.clone();
            checkout.progress(move |_, done, total| {
                watch.report(CloneStep {
                    phase: ClonePhase::Writing,
                    done: done as u32,
                    total: total as u32,
                    bytes: 0,
                });
            });
            // A name that this system cannot hold would fail the whole checkout. It stays in
            // the index without a file.
            let odd = files.keys().any(|path| Workdir::bad_name(path));
            if odd {
                checkout.disable_pathspec_match(true);
                for path in files.keys().filter(|path| !Workdir::bad_name(path)) {
                    checkout.path(path.as_str());
                }
            }
            repo.checkout_head(Some(&mut checkout))
                .map_err(Failure::git)?;
            if odd {
                let mut index = repo.index().map_err(Failure::git)?;
                index.read_tree(&tree).map_err(Failure::git)?;
                index.write().map_err(Failure::git)?;
            }
        }
        Ok(())
    }

    // Takes a finished clone out of its place: the files that it wrote, its git folder, and the
    // folders that are then empty.
    pub fn take_back(root: &Path, existed: bool) -> Result<(), SyncError> {
        let files: Vec<PathBuf> = Repository::open(root)
            .and_then(|repo| repo.index())
            .map_err(Failure::git)?
            .iter()
            .map(|entry| String::from_utf8_lossy(&entry.path).into_owned())
            // A name that this system cannot hold was never written, and here it can lead out of
            // the folder.
            .filter(|path| !Workdir::bad_name(path))
            .map(|path| root.join(path))
            .collect();
        for file in &files {
            let _ = fs::remove_file(file);
            for folder in file
                .ancestors()
                .skip(1)
                .take_while(|folder| *folder != root)
            {
                // Only an empty folder can go this way.
                if fs::remove_dir(folder).is_err() {
                    break;
                }
            }
        }
        fs::remove_dir_all(root.join(".git")).map_err(Failure::io)?;
        if !existed {
            let _ = fs::remove_dir(root);
        }
        Ok(())
    }
}
