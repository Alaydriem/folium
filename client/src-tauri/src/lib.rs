pub mod app_paths;
mod app_setup;
pub mod app_state;
mod build_number;
mod commands;
mod core_setup;
pub mod credentials;
pub mod events;
mod folium_app;
pub mod host;
pub mod logging;
pub mod services;
pub mod sync_core;
pub mod system_opener;
#[cfg(feature = "test-instance")]
pub mod test_instance;
pub mod tray;
pub mod window;

pub use build_number::BuildNumber;
pub use folium_app::FoliumApp;
pub use sync_core::SyncCore;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "ios")]
    {
        host::ios::RetryTask::register();
        host::ios::TapDelegate::install();
    }
    FoliumApp::new().run();
}
