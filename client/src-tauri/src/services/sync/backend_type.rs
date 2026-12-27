use std::path::Path;

use common::errors::SyncError;
use common::structs::sync::backend::{
    Author, CloneWatch, Credentials, FileHistory, IncomingChanges, LockState, MergeReport,
    PushResult, ScanResult, StopFlag,
};
use common::structs::{GitIdentity, HiddenGroup, HistoryEntry, RepoPath};
use common::traits::SyncBackend;

use super::git::GitBackend;

pub enum SyncBackendType {
    Git(GitBackend),
}

impl SyncBackendType {
    pub(crate) fn token(&self) -> Option<&str> {
        match self {
            Self::Git(b) => b.token(),
        }
    }
}

impl SyncBackend for SyncBackendType {
    fn open(root: &Path) -> Result<Self, SyncError> {
        GitBackend::open(root).map(Self::Git)
    }

    fn clone_watched(
        url: &str,
        root: &Path,
        credentials: Credentials,
        watch: CloneWatch,
    ) -> Result<Self, SyncError> {
        GitBackend::clone_watched(url, root, credentials, watch).map(Self::Git)
    }

    fn take_back_clone(root: &Path, existed: bool) -> Result<(), SyncError> {
        GitBackend::take_back_clone(root, existed)
    }

    fn init(root: &Path) -> Result<Self, SyncError> {
        GitBackend::init(root).map(Self::Git)
    }

    fn set_credentials(&mut self, credentials: Credentials) {
        match self {
            Self::Git(b) => b.set_credentials(credentials),
        }
    }

    fn set_author(&mut self, author: Option<Author>) {
        match self {
            Self::Git(b) => b.set_author(author),
        }
    }

    fn set_stop(&mut self, stop: StopFlag) {
        match self {
            Self::Git(b) => b.set_stop(stop),
        }
    }

    fn system_identity() -> GitIdentity {
        GitBackend::system_identity()
    }

    fn lock_state(&self) -> Result<LockState, SyncError> {
        match self {
            Self::Git(b) => b.lock_state(),
        }
    }

    fn scan(&mut self) -> Result<ScanResult, SyncError> {
        match self {
            Self::Git(b) => b.scan(),
        }
    }

    fn commit(&mut self, message: &str, device: &str) -> Result<Option<String>, SyncError> {
        match self {
            Self::Git(b) => b.commit(message, device),
        }
    }

    fn fetch(&mut self) -> Result<(), SyncError> {
        match self {
            Self::Git(b) => b.fetch(),
        }
    }

    fn incoming(&self) -> Result<IncomingChanges, SyncError> {
        match self {
            Self::Git(b) => b.incoming(),
        }
    }

    fn outgoing(&self) -> Result<IncomingChanges, SyncError> {
        match self {
            Self::Git(b) => b.outgoing(),
        }
    }

    fn merge(&mut self, device: &str, tip: &str) -> Result<MergeReport, SyncError> {
        match self {
            Self::Git(b) => b.merge(device, tip),
        }
    }

    fn push(&mut self, tip: &str) -> Result<PushResult, SyncError> {
        match self {
            Self::Git(b) => b.push(tip),
        }
    }

    fn history(&self, limit: usize) -> Result<Vec<HistoryEntry>, SyncError> {
        match self {
            Self::Git(b) => b.history(limit),
        }
    }

    fn file_history(
        &self,
        path: &RepoPath,
        known: Option<&FileHistory>,
    ) -> Result<FileHistory, SyncError> {
        match self {
            Self::Git(b) => b.file_history(path, known),
        }
    }

    fn file_at(&self, id: &str, path: &RepoPath) -> Result<Vec<u8>, SyncError> {
        match self {
            Self::Git(b) => b.file_at(id, path),
        }
    }

    fn hidden(&self) -> Result<Vec<HiddenGroup>, SyncError> {
        match self {
            Self::Git(b) => b.hidden(),
        }
    }
}
