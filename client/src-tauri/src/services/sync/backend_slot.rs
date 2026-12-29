use std::path::PathBuf;

use common::errors::SyncError;
use common::traits::SyncBackend;

use super::SyncBackendType;

// One open backend that moves to a blocking thread for each call.
pub(crate) struct BackendSlot {
    backend: Option<SyncBackendType>,
}

impl BackendSlot {
    pub async fn open(root: PathBuf) -> Result<Self, SyncError> {
        let backend = tokio::task::spawn_blocking(move || SyncBackendType::open(&root))
            .await
            .map_err(|e| SyncError::Git(e.to_string()))??;
        Ok(Self {
            backend: Some(backend),
        })
    }

    pub async fn call<T: Send + 'static>(
        &mut self,
        action: impl FnOnce(&mut SyncBackendType) -> Result<T, SyncError> + Send + 'static,
    ) -> Result<T, SyncError> {
        let mut backend = self
            .backend
            .take()
            .ok_or_else(|| SyncError::Git("the notebook is closed".to_string()))?;
        let (backend, result) = tokio::task::spawn_blocking(move || {
            let result = action(&mut backend);
            (backend, result)
        })
        .await
        .map_err(|e| SyncError::Git(e.to_string()))?;
        self.backend = Some(backend);
        result
    }
}
