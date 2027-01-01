use std::path::Path;

use common::errors::SyncError;
use common::structs::sync::backend::{
    Author, ChangeContents, CloneWatch, Credentials, FileHistory, HelperLogin, IncomingChanges,
    LockState, MergeReport, PushResult, PushWatch, RemoteLook, ScanResult, StopFlag,
    VersionContents,
};
use common::structs::{
    GitIdentity, HiddenGroup, HistoryEntry, NoteVersions, RepoPath, VersionPlace,
};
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

    fn clone_branch(
        url: &str,
        root: &Path,
        credentials: Credentials,
        watch: CloneWatch,
        branch: Option<&str>,
    ) -> Result<Self, SyncError> {
        GitBackend::clone_branch(url, root, credentials, watch, branch).map(Self::Git)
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

    fn ask_no_helper(&mut self) {
        match self {
            Self::Git(b) => b.ask_no_helper(),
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

    fn commit(
        &mut self,
        message: &str,
        device: &str,
        outside: &[String],
    ) -> Result<Option<String>, SyncError> {
        match self {
            Self::Git(b) => b.commit(message, device, outside),
        }
    }

    fn fetch(&mut self) -> Result<(), SyncError> {
        match self {
            Self::Git(b) => b.fetch(),
        }
    }

    fn remote_tip(&mut self, kept: Option<&HelperLogin>) -> Result<Option<String>, SyncError> {
        match self {
            Self::Git(b) => b.remote_tip(kept),
        }
    }

    fn look(&mut self, address: &str) -> Result<RemoteLook, SyncError> {
        match self {
            Self::Git(b) => b.look(address),
        }
    }

    fn helper_login(&self) -> Option<HelperLogin> {
        match self {
            Self::Git(b) => b.helper_login(),
        }
    }

    fn tracked_tip(&self) -> Result<Option<String>, SyncError> {
        match self {
            Self::Git(b) => b.tracked_tip(),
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

    fn push(&mut self, tip: &str, watch: &PushWatch) -> Result<PushResult, SyncError> {
        match self {
            Self::Git(b) => b.push(tip, watch),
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

    fn versions(&self, path: &RepoPath, limit: usize) -> Result<NoteVersions, SyncError> {
        match self {
            Self::Git(b) => b.versions(path, limit),
        }
    }

    fn version_contents(
        &self,
        path: &RepoPath,
        id: Option<&str>,
        since: Option<&VersionPlace>,
    ) -> Result<VersionContents, SyncError> {
        match self {
            Self::Git(b) => b.version_contents(path, id, since),
        }
    }

    fn change_contents(&self, id: &str, path: &RepoPath) -> Result<ChangeContents, SyncError> {
        match self {
            Self::Git(b) => b.change_contents(id, path),
        }
    }

    fn file_at(&self, id: &str, path: &RepoPath) -> Result<Vec<u8>, SyncError> {
        match self {
            Self::Git(b) => b.file_at(id, path),
        }
    }

    fn blob_at(&self, id: &str, path: &RepoPath, limit: u64) -> Result<Option<Vec<u8>>, SyncError> {
        match self {
            Self::Git(b) => b.blob_at(id, path, limit),
        }
    }

    fn blob_size_at(&self, id: &str, path: &RepoPath) -> Result<u64, SyncError> {
        match self {
            Self::Git(b) => b.blob_size_at(id, path),
        }
    }

    fn hidden(&self) -> Result<Vec<HiddenGroup>, SyncError> {
        match self {
            Self::Git(b) => b.hidden(),
        }
    }
}
