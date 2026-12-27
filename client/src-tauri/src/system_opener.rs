use std::path::Path;

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

// Hands a file to the operating system.
pub struct SystemOpener {
    handle: AppHandle,
}

impl SystemOpener {
    pub fn new(handle: AppHandle) -> Self {
        Self { handle }
    }

    pub fn reveal(&self, path: &Path) -> Result<(), anyhow::Error> {
        Ok(self.handle.opener().reveal_item_in_dir(path)?)
    }

    pub fn open(&self, path: &Path) -> Result<(), anyhow::Error> {
        Ok(self
            .handle
            .opener()
            .open_path(path.to_string_lossy(), None::<&str>)?)
    }
}
