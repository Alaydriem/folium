use std::sync::Arc;

use parking_lot::Mutex;
use tokio_util::sync::CancellationToken;

use crate::app_paths::AppPaths;
use crate::credentials::TokenStore;
use crate::events::EventBus;
use crate::host::SyncHostType;
use crate::services::files::FileService;
use crate::services::repos::RepoService;
use crate::services::sync::{RepoProvisioner, SyncEngine};
use crate::services::trash::TrashService;

// The core of this process, once something needed it.
static SHARED: Mutex<Option<Arc<SyncCore>>> = Mutex::new(None);

// All that a sync needs, with no window. Nothing in it runs by itself until `AppState` starts it.
pub struct SyncCore {
    pub paths: AppPaths,
    pub events: EventBus,
    pub tokens: Arc<TokenStore>,
    pub repos: Arc<RepoService>,
    pub trash: Arc<TrashService>,
    pub files: Arc<FileService>,
    pub sync: Arc<SyncEngine>,
    pub host: Arc<SyncHostType>,
    pub shutdown: CancellationToken,
}

impl SyncCore {
    pub fn new(paths: AppPaths, tokens: Arc<TokenStore>, host: Arc<SyncHostType>) -> Self {
        let events = EventBus::new();
        let shutdown = CancellationToken::new();
        let provisioner = RepoProvisioner::new_shared(tokens.clone());
        let repos = RepoService::new_shared(
            paths.clone(),
            tokens.clone(),
            provisioner.clone(),
            events.clone(),
        );
        let trash = TrashService::new_shared(paths.clone(), repos.clone(), events.clone());
        let files = FileService::new_shared(
            repos.clone(),
            trash.clone(),
            events.clone(),
            shutdown.child_token(),
        );
        let sync = SyncEngine::new_shared(
            paths.clone(),
            repos.clone(),
            files.clone(),
            trash.clone(),
            provisioner,
            tokens.clone(),
            events.clone(),
            shutdown.child_token(),
            host.clone(),
        );
        Self {
            paths,
            events,
            tokens,
            repos,
            trash,
            files,
            sync,
            host,
            shutdown,
        }
    }

    // A process has one core, because the locks of the repos are in it. The first caller makes
    // it. When that fails, the next caller tries again.
    pub fn shared(
        make: impl FnOnce() -> Result<SyncCore, anyhow::Error>,
    ) -> Result<Arc<SyncCore>, anyhow::Error> {
        let mut shared = SHARED.lock();
        if let Some(core) = &*shared {
            return Ok(core.clone());
        }
        let core = Arc::new(make()?);
        *shared = Some(core.clone());
        Ok(core)
    }
}
