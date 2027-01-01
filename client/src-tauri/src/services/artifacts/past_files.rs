use std::path::Path;

use common::errors::SyncError;
use common::structs::RepoPath;
use common::traits::SyncBackend;

use crate::services::sync::backend_type::SyncBackendType;

// The files of a notebook as one sync holds them. They come from git, never from the disk.
pub(crate) struct PastFiles {
    backend: SyncBackendType,
}

impl PastFiles {
    // One old file is held in memory as a whole.
    const SIZE_LIMIT: u64 = 32 * 1024 * 1024;

    pub fn open(root: &Path) -> Result<Self, SyncError> {
        SyncBackendType::open(root).map(|backend| Self { backend })
    }

    // Whether the file is small enough to be given. It is not read.
    pub fn fits(&self, id: &str, path: &RepoPath) -> Result<bool, SyncError> {
        Ok(self.backend.blob_size_at(id, path)? <= Self::SIZE_LIMIT)
    }

    // None for a file that is too large to give.
    pub fn file(&self, id: &str, path: &RepoPath) -> Result<Option<Vec<u8>>, SyncError> {
        self.backend.blob_at(id, path, Self::SIZE_LIMIT)
    }
}
