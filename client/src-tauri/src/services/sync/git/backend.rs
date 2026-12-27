use std::path::Path;

use common::errors::SyncError;
use common::structs::sync::backend::{
    Author, CloneWatch, Credentials, FileHistory, IncomingChanges, LockState, MergeReport,
    PushResult, ScanResult, StopFlag,
};
use common::structs::{GitIdentity, HiddenGroup, HistoryEntry, RepoPath};
use common::traits::SyncBackend;
use git2::{ErrorCode, Repository};

use super::checkout::Checkout;
use super::cloner::Cloner;
use super::committer::Committer;
use super::failure::Failure;
use super::file_history_reader::FileHistoryReader;
use super::hidden_finder::HiddenFinder;
use super::history_reader::HistoryReader;
use super::incoming_reader::IncomingReader;
use super::long_paths::LongPaths;
use super::merger::Merger;
use super::outgoing_reader::OutgoingReader;
use super::remote_link::RemoteLink;
use super::repo_probe::RepoProbe;
use super::scan_snapshot::ScanSnapshot;
use super::scanner::Scanner;
use super::workdir::Workdir;

// Sync through libgit2. It starts no git program and runs no hooks.
pub struct GitBackend {
    repo: Repository,
    credentials: Credentials,
    author: Option<Author>,
    snapshot: Option<ScanSnapshot>,
    stop: StopFlag,
}

impl GitBackend {
    fn wrap(repo: Repository, credentials: Credentials) -> Result<Self, SyncError> {
        if repo.is_bare() {
            return Err(SyncError::NotARepo);
        }
        LongPaths::use_if_present(&repo)?;
        Ok(Self {
            repo,
            credentials,
            author: None,
            snapshot: None,
            stop: StopFlag::new(),
        })
    }

    // libgit2 reads the ignore, attribute and config files once for each open repo. A new one
    // sees what the person or another program changed since.
    fn reopened(&self) -> Result<Repository, SyncError> {
        let root = self.repo.workdir().ok_or(SyncError::NotARepo)?;
        let repo = Repository::open(root).map_err(Failure::git)?;
        LongPaths::use_if_present(&repo)?;
        Ok(repo)
    }
}

impl GitBackend {
    // The token that this repo was cloned with, from the field or from the address.
    pub(crate) fn token(&self) -> Option<&str> {
        self.credentials.token.as_deref()
    }
}

impl SyncBackend for GitBackend {
    fn open(root: &Path) -> Result<Self, SyncError> {
        let repo = Repository::open(root).map_err(|e| match e.code() {
            ErrorCode::NotFound => SyncError::NotARepo,
            _ => Failure::git(e),
        })?;
        Self::wrap(repo, Credentials::default())
    }

    fn clone_watched(
        url: &str,
        root: &Path,
        credentials: Credentials,
        watch: CloneWatch,
    ) -> Result<Self, SyncError> {
        let (repo, credentials) = Cloner::run(url, root, credentials, &watch)?;
        Self::wrap(repo, credentials)
    }

    fn take_back_clone(root: &Path, existed: bool) -> Result<(), SyncError> {
        Cloner::take_back(root, existed)
    }

    fn init(root: &Path) -> Result<Self, SyncError> {
        let mut options = git2::RepositoryInitOptions::new();
        options.no_reinit(true);
        let repo = Repository::init_opts(root, &options).map_err(Failure::git)?;
        LongPaths::prepare(&repo)?;
        Self::wrap(repo, Credentials::default())
    }

    fn set_credentials(&mut self, credentials: Credentials) {
        self.credentials = credentials;
    }

    fn set_author(&mut self, author: Option<Author>) {
        self.author = author;
    }

    fn set_stop(&mut self, stop: StopFlag) {
        self.stop = stop;
    }

    fn system_identity() -> GitIdentity {
        let config = git2::Config::open_default();
        let value = |key: &str| {
            let text = config.as_ref().ok()?.get_string(key).ok()?;
            Some(text).filter(|text| !text.trim().is_empty())
        };
        GitIdentity {
            name: value("user.name"),
            email: value("user.email"),
        }
    }

    fn lock_state(&self) -> Result<LockState, SyncError> {
        RepoProbe::lock_state(&self.repo)
    }

    fn scan(&mut self) -> Result<ScanResult, SyncError> {
        self.snapshot = None;
        RepoProbe::supported(&self.repo)?;
        self.repo = self.reopened()?;
        LongPaths::prepare(&self.repo)?;
        Workdir::new(&self.repo)?.clear_old_stages();
        let mut recovered = MergeReport::default();
        let waiting = Checkout::new(&self.repo)?.recover(&mut recovered)?;
        let mut snapshot = Scanner::new(&self.repo)?.scan(&waiting)?;
        snapshot.result.recovered = recovered;
        let result = snapshot.result.clone();
        self.snapshot = Some(snapshot);
        Ok(result)
    }

    fn commit(&mut self, message: &str, device: &str) -> Result<Option<String>, SyncError> {
        RepoProbe::ready(&self.repo)?;
        let snapshot = self.snapshot.take().ok_or(SyncError::NotScanned)?;
        LongPaths::prepare(&self.repo)?;
        Committer::commit(&self.repo, &snapshot, message, device, self.author.as_ref())
    }

    fn fetch(&mut self) -> Result<(), SyncError> {
        RepoProbe::supported(&self.repo)?;
        LongPaths::prepare(&self.repo)?;
        match RemoteLink::find(&self.repo)? {
            Some(link) => link.fetch(&self.repo, &self.credentials, &self.stop),
            None => Ok(()),
        }
    }

    fn incoming(&self) -> Result<IncomingChanges, SyncError> {
        let Some(link) = RemoteLink::find(&self.repo)? else {
            return Ok(IncomingChanges::default());
        };
        let Some(theirs) = link.tracking_commit(&self.repo)? else {
            return Ok(IncomingChanges::default());
        };
        let ours = RepoProbe::head_commit(&self.repo)?;
        IncomingReader::read(&self.repo, ours.as_ref(), &theirs)
    }

    fn outgoing(&self) -> Result<IncomingChanges, SyncError> {
        OutgoingReader::read(&self.repo)
    }

    fn merge(&mut self, device: &str, tip: &str) -> Result<MergeReport, SyncError> {
        let branch = RepoProbe::ready(&self.repo)?;
        LongPaths::prepare(&self.repo)?;
        // Whatever it does, the folder may differ from what the last scan saw.
        self.snapshot = None;
        let branch = match RemoteLink::find(&self.repo)? {
            Some(link) => link.branch,
            None => branch,
        };
        Merger::new(&self.repo, self.author.as_ref()).run(&branch, device, tip)
    }

    fn push(&mut self, tip: &str) -> Result<PushResult, SyncError> {
        RepoProbe::ready(&self.repo)?;
        LongPaths::prepare(&self.repo)?;
        match RemoteLink::find(&self.repo)? {
            Some(link) => link.push(&self.repo, &self.credentials, tip, &self.stop),
            None => Ok(PushResult::NoRemote),
        }
    }

    fn history(&self, limit: usize) -> Result<Vec<HistoryEntry>, SyncError> {
        HistoryReader::list(&self.repo, limit)
    }

    fn file_history(
        &self,
        path: &RepoPath,
        known: Option<&FileHistory>,
    ) -> Result<FileHistory, SyncError> {
        FileHistoryReader::read(&self.repo, path, known)
    }

    fn file_at(&self, id: &str, path: &RepoPath) -> Result<Vec<u8>, SyncError> {
        // It stages the file inside .git.
        LongPaths::prepare(&self.repo)?;
        HistoryReader::file_at(&self.repo, id, path)
    }

    fn hidden(&self) -> Result<Vec<HiddenGroup>, SyncError> {
        HiddenFinder::find(&self.reopened()?)
    }
}
