use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use common::structs::sync::backend::{CloneWatch, Credentials};
use common::traits::SyncBackend;

use super::{RemoteStore, SyncBackendType};
use crate::credentials::TokenStore;

// Makes and checks the git repo of a folder that joins the list.
pub struct RepoProvisioner {
    // Held for the constructor's callers; the token of a clone comes with the call.
    _tokens: Arc<TokenStore>,
}

impl RepoProvisioner {
    pub fn new(tokens: Arc<TokenStore>) -> Self {
        Self { _tokens: tokens }
    }

    pub fn new_shared(tokens: Arc<TokenStore>) -> Arc<Self> {
        Arc::new(Self::new(tokens))
    }

    pub async fn init(&self, root: &Path) -> Result<(), anyhow::Error> {
        Self::blocking(root, |root| {
            SyncBackendType::init(root)?;
            Ok(())
        })
        .await
    }

    pub async fn open(&self, root: &Path) -> Result<(), anyhow::Error> {
        Self::blocking(root, |root| {
            SyncBackendType::open(root)?;
            Ok(())
        })
        .await
    }

    // A clone that fails leaves no folder that it made, and no folder that was there goes.
    // Returns the token to keep, which may have come inside the address.
    pub async fn clone_to(
        &self,
        url: &str,
        root: &Path,
        token: Option<&str>,
    ) -> Result<Option<String>, anyhow::Error> {
        self.clone_watched(url, root, token, CloneWatch::silent())
            .await
    }

    pub async fn clone_watched(
        &self,
        url: &str,
        root: &Path,
        token: Option<&str>,
        watch: CloneWatch,
    ) -> Result<Option<String>, anyhow::Error> {
        let url = url.to_string();
        let credentials = Credentials {
            username: None,
            token: token.map(str::to_string),
        };
        Self::blocking(root, move |root| {
            let missing: Vec<&Path> = root
                .ancestors()
                .skip(1)
                .take_while(|folder| !folder.exists())
                .collect();
            let cloned = SyncBackendType::clone_watched(&url, root, credentials, watch);
            if cloned.is_err() {
                for folder in missing {
                    // Only an empty folder can go this way.
                    let _ = fs::remove_dir(folder);
                }
            }
            Ok(cloned?.token().map(str::to_string))
        })
        .await
    }

    pub async fn take_back_clone(&self, root: &Path, existed: bool) -> Result<(), anyhow::Error> {
        Self::blocking(root, move |root| {
            Ok(SyncBackendType::take_back_clone(root, existed)?)
        })
        .await
    }

    pub async fn current_branch(&self, root: &Path) -> Result<Option<String>, anyhow::Error> {
        Self::blocking(root, |root| {
            Ok(SyncBackendType::open(root)?.lock_state()?.branch)
        })
        .await
    }

    // The branch that sync would work on. None without a remote, because nothing can sync then,
    // and None for a detached HEAD.
    pub async fn remote_branch(&self, root: &Path) -> Result<Option<String>, anyhow::Error> {
        Self::blocking(root, |root| {
            let state = SyncBackendType::open(root)?.lock_state()?;
            Ok(state.branch.filter(|_| state.has_remote))
        })
        .await
    }

    // The address that the repo syncs with. None without a remote.
    pub async fn address(
        &self,
        root: &Path,
        synced: Option<String>,
    ) -> Result<Option<String>, anyhow::Error> {
        Self::blocking(root, move |root| {
            Ok(RemoteStore::address(root, synced.as_deref())?)
        })
        .await
    }

    // Gives the config from before, for `restore_config`.
    pub async fn set_address(
        &self,
        root: &Path,
        address: &str,
        synced: Option<String>,
    ) -> Result<Vec<u8>, anyhow::Error> {
        let address = address.to_string();
        Self::blocking(root, move |root| {
            Ok(RemoteStore::set(root, &address, synced.as_deref())?)
        })
        .await
    }

    pub async fn restore_config(&self, root: &Path, config: Vec<u8>) -> Result<(), anyhow::Error> {
        Self::blocking(root, move |root| Ok(RemoteStore::restore(root, &config)?)).await
    }

    async fn blocking<T: Send + 'static>(
        root: &Path,
        action: impl FnOnce(&Path) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let root: PathBuf = root.to_path_buf();
        tokio::task::spawn_blocking(move || action(&root)).await?
    }
}
