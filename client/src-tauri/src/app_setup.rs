use std::sync::Arc;

use tauri::{App, AppHandle, Manager};
use tauri_plugin_curia::curia;

use crate::BuildNumber;
use crate::app_paths::AppPaths;
use crate::app_state::AppState;
use crate::core_setup::CoreSetup;
use crate::events::EventForwarder;
#[cfg(desktop)]
use crate::host::FileDoor;
use crate::host::LinkDoor;
#[cfg(windows)]
use crate::host::MarkdownFiles;
#[cfg(windows)]
use crate::services::artifacts::BrowserArguments;
use crate::sync_core::SyncCore;
use crate::system_opener::SystemOpener;
#[cfg(desktop)]
use crate::tray::{Background, LoginEntry, LoginStart, SignIn};
#[cfg(desktop)]
use crate::window::PlaceKeeper;

pub(crate) struct AppSetup {
    handle: AppHandle,
}

impl AppSetup {
    pub(crate) fn new(handle: AppHandle) -> Self {
        Self { handle }
    }

    pub(crate) fn run(&self, app: &mut App) -> Result<(), anyhow::Error> {
        let mut paths = AppPaths::new(app.path().app_data_dir()?, app.path().app_cache_dir()?);
        // A phone keeps its notebooks in the data of the app, and a test build writes nothing
        // into the folders of the person.
        if cfg!(all(desktop, not(feature = "test-instance")))
            && let Ok(documents) = app.path().document_dir()
        {
            paths.documents_dir = documents;
        }
        // The keyring plugin has set the store of the system by now.
        let service = CoreSetup::keyring_service(&self.handle.config().identifier);
        let setup = CoreSetup::new(paths, app.path().app_log_dir()?, service);
        let core = setup.core()?;

        #[cfg(feature = "test-instance")]
        crate::test_instance::TestInstance::fault();

        #[cfg(target_os = "android")]
        crate::host::android::AndroidBridge::compare(&setup);
        #[cfg(target_os = "ios")]
        self.prepare_retry(&setup, &core);

        curia::info!("app starting", {
            "version": env!("CARGO_PKG_VERSION"),
            "commit": env!("BUILD_COMMIT"),
            "build": BuildNumber::new(option_env!("APP_BUILD_NUMBER")).label(),
        });

        let git = git2::Version::get();
        let (major, minor, patch) = git.libgit2_version();
        curia::info!("git library", {
            "version": format!("{major}.{minor}.{patch}"),
            "https": git.https(),
            "ssh": git.ssh(),
        });

        #[cfg(desktop)]
        app.handle()
            .plugin(tauri_plugin_updater::Builder::new().build())?;

        #[cfg(target_os = "ios")]
        self.disable_content_inset(app)?;

        self.manage_state(app, core)
    }

    fn manage_state(&self, app: &mut App, core: Arc<SyncCore>) -> Result<(), anyhow::Error> {
        // Before anything reads the settings or the list.
        core.repos.import_backup();
        // Before the window, which a page of the app cannot change on Windows.
        let external = core.repos.external_content();
        #[cfg(windows)]
        self.open_window(app, external)?;

        let forwarder = EventForwarder::new(self.handle.clone(), core.events.subscribe());
        let state = AppState::new(
            self.handle.clone(),
            core,
            SystemOpener::new(self.handle.clone()),
        );

        state.artifacts.made_window(external);
        if let Some(window) = app.get_webview_window("main") {
            state.artifacts.apply_platform_block(&window, external);
        }
        app.manage(state);
        #[cfg(desktop)]
        {
            self.place_window(app)?;
            self.keep_in_background(app)?;
        }
        #[cfg(windows)]
        {
            crate::tray::SessionEnd::watch(app.handle());
            crate::tray::PowerWatch::watch(app.handle());
        }

        // After the window has its place, because a link shows it.
        LinkDoor::open(&self.handle);
        LinkDoor::register(&self.handle);
        #[cfg(windows)]
        self.register_markdown_files();
        #[cfg(desktop)]
        FileDoor::open(&self.handle);

        #[cfg(target_os = "ios")]
        {
            let handle = self.handle.clone();
            crate::host::ios::ScreenWatch::on_leave(move || {
                if let Some(state) = handle.try_state::<AppState>() {
                    state.left();
                }
            });
        }

        tauri::async_runtime::spawn(forwarder.run());
        let handle = self.handle.clone();
        tauri::async_runtime::spawn(async move { handle.state::<AppState>().start().await });

        Ok(())
    }

    // At each start, so that the type opens with this program also after a new version.
    #[cfg(windows)]
    fn register_markdown_files(&self) {
        if !LinkDoor::may_register() {
            return;
        }
        let registered = std::env::current_exe()
            .map_err(anyhow::Error::from)
            .and_then(|program| MarkdownFiles::new("Software").register(&program));
        if registered.is_err() {
            curia::warn!("Folium could not register for Markdown files");
        }
    }

    #[cfg(desktop)]
    fn keep_in_background(&self, app: &mut App) -> Result<(), anyhow::Error> {
        Background::make_icon(app.handle());
        Background::follow_stuck(app.handle());
        let entry = LoginEntry::of(app.handle());
        if let Err(e) = LoginStart::new(&entry).refresh() {
            curia::warn!("the login entry was not written", { "error": e.to_string() });
        }
        if !SignIn::started(std::env::args_os()) {
            if let Some(window) = app.get_webview_window("main") {
                window.show()?;
                window.set_focus()?;
            }
            return Ok(());
        }
        let keep = app.state::<AppState>().repos.keeps_running();
        if SignIn::stays_hidden(true, &app.state::<Background>(), keep) {
            Background::hide(app.handle())?;
        } else {
            Background::show(app.handle());
        }
        Ok(())
    }

    // The window is made hidden, so that it does not show in one place and then in another.
    #[cfg(desktop)]
    fn place_window(&self, app: &mut App) -> Result<(), anyhow::Error> {
        let Some(window) = app.get_webview_window("main") else {
            return Ok(());
        };
        let keeper = PlaceKeeper::new(window, &app.path().app_data_dir()?);
        keeper.restore();
        keeper.watch();
        app.manage(keeper);
        Ok(())
    }

    #[cfg(windows)]
    fn open_window(&self, app: &mut App, external: bool) -> Result<(), anyhow::Error> {
        for config in &self.handle.config().app.windows {
            let mut config = config.clone();
            config.create = true;
            config.additional_browser_args = config
                .additional_browser_args
                .map(|written| BrowserArguments::of(&written, external));
            #[cfg(feature = "test-instance")]
            if let Some(port) = std::env::var_os(crate::test_instance::TestInstance::PORT) {
                let written = config.additional_browser_args.unwrap_or_default();
                let also =
                    std::env::var_os(crate::test_instance::TestInstance::ALSO).unwrap_or_default();
                config.additional_browser_args =
                    Some(
                        crate::test_instance::TestInstance::browser_arguments(
                            &written, &port, &also,
                        )
                        .ok_or_else(|| {
                            anyhow::anyhow!("the arguments of the test are not usable")
                        })?,
                    );
            }
            tauri::WebviewWindowBuilder::from_config(app, &config)?.build()?;
        }
        Ok(())
    }

    #[cfg(target_os = "ios")]
    fn prepare_retry(&self, setup: &CoreSetup, core: &SyncCore) {
        use crate::host::ios::{IosHost, RetryTask};

        RetryTask::report();
        match CoreSetup::of_bundle() {
            Ok(own) => own.compare(setup),
            Err(e) => curia::error!("a retry has no folders", { "error": e.to_string() }),
        }
        // Else the start would count as the person who came back.
        if IosHost::started_unseen() {
            core.sync.leave();
        }
    }

    // The page places its own safe areas, so UIKit must not add a second inset.
    #[cfg(target_os = "ios")]
    fn disable_content_inset(&self, app: &mut App) -> Result<(), anyhow::Error> {
        use objc2::msg_send;
        use objc2::runtime::AnyObject;

        if let Some(window) = app.get_webview_window("main") {
            window.with_webview(|webview| unsafe {
                let view = webview.inner() as *mut AnyObject;
                let scroll: *mut AnyObject = msg_send![view, scrollView];
                // UIScrollViewContentInsetAdjustmentNever
                let _: () = msg_send![scroll, setContentInsetAdjustmentBehavior: 2isize];
            })?;
        }

        Ok(())
    }
}
