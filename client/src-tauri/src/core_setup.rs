use std::path::PathBuf;
use std::sync::Arc;

use crate::app_paths::AppPaths;
use crate::credentials::TokenStore;
use crate::host::SyncHostType;
use crate::logging::LoggingSetup;
use crate::services::reports::{ReportKeys, ReportService};
use crate::sync_core::SyncCore;

// Makes the core of this process, for the window or for a run with no window.
#[derive(PartialEq)]
pub(crate) struct CoreSetup {
    paths: AppPaths,
    log_dir: PathBuf,
    keyring_service: String,
}

impl CoreSetup {
    pub(crate) fn new(paths: AppPaths, log_dir: PathBuf, keyring_service: String) -> Self {
        Self {
            paths,
            log_dir,
            keyring_service,
        }
    }

    // The setup that the window will have, for a run that comes before it or without it.
    #[cfg(target_os = "ios")]
    pub(crate) fn of_bundle() -> Result<Self, anyhow::Error> {
        use anyhow::Context;

        let identifier = objc2_foundation::NSBundle::mainBundle()
            .bundleIdentifier()
            .context("the app has no identifier")?
            .to_string();
        let data = dirs::data_dir()
            .context("no data folder")?
            .join(&identifier);
        let cache = dirs::cache_dir()
            .context("no cache folder")?
            .join(&identifier);
        let logs = dirs::data_local_dir()
            .context("no log folder")?
            .join(&identifier)
            .join("logs");
        let service = Self::keyring_service(&identifier);
        Ok(Self::new(AppPaths::new(data, cache), logs, service))
    }

    // A run with no window must use the folders and the tokens of the app.
    #[cfg(mobile)]
    pub(crate) fn compare(&self, window: &Self) {
        use tauri_plugin_curia::curia;

        if self == window {
            curia::info!("same folders: true");
        } else {
            curia::error!("same folders: false");
        }
    }

    // The name under which the tokens of the repos are stored.
    pub(crate) fn keyring_service(identifier: &str) -> String {
        format!("{identifier}-repos")
    }

    pub(crate) fn core(&self) -> Result<Arc<SyncCore>, anyhow::Error> {
        SyncCore::shared(|| {
            // First, so that a fault of the rest of the start is reported.
            let reports = ReportService::install(self.paths.data_dir.clone(), &ReportKeys::baked());
            LoggingSetup::new(self.log_dir.clone()).install()?;
            self.install_transport();
            let core = SyncCore::new(
                self.paths.clone(),
                Arc::new(TokenStore::keyring(self.keyring_service.clone())),
                Arc::new(Self::host()),
            );
            // Also for a run with no window, which writes reports too.
            if let Ok(settings) = core.repos.saved_settings() {
                reports.follow(&settings);
            }
            Ok(core)
        })
    }

    #[cfg(target_os = "ios")]
    fn host() -> SyncHostType {
        SyncHostType::Ios(crate::host::ios::IosHost::new())
    }

    #[cfg(target_os = "android")]
    fn host() -> SyncHostType {
        SyncHostType::Android(crate::host::android::AndroidHost::new())
    }

    #[cfg(desktop)]
    fn host() -> SyncHostType {
        SyncHostType::None
    }

    // libgit2 is built without a web client on a phone.
    #[cfg(mobile)]
    fn install_transport(&self) {
        use tauri_plugin_curia::curia;

        use crate::services::sync::{HttpTransport, PlainHttp};

        if let Err(e) = HttpTransport::install(PlainHttp::Refused) {
            curia::error!("git cannot reach a server", { "error": e.to_string() });
        }
    }

    #[cfg(desktop)]
    fn install_transport(&self) {}
}
