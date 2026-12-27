#[cfg(target_os = "android")]
pub mod android;
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub mod apple;
#[cfg(target_os = "linux")]
pub mod linux;

use tauri::WebviewWindow;

// The network block of one platform, below the sandbox and the CSP. Those two let a preconnect and
// a frame that navigates itself open a connection.
pub struct PlatformBlock;

impl PlatformBlock {
    // Sets the block, or takes it off when pages may load external content. Windows blocks with
    // the browser arguments of its window.
    #[allow(unused_variables)]
    pub fn apply(window: &WebviewWindow, external: bool) {
        #[cfg(target_os = "android")]
        android::AndroidBlock::apply(window, external);
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        apple::AppleBlock::apply(window, external);
        #[cfg(target_os = "linux")]
        linux::LinuxBlock::apply(window, external);
    }
}
