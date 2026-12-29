use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

use super::LoginItem;

pub struct AutostartItem {
    handle: AppHandle,
}

impl AutostartItem {
    pub fn new(handle: AppHandle) -> Self {
        Self { handle }
    }
}

impl LoginItem for AutostartItem {
    fn is_on(&self) -> Result<bool, anyhow::Error> {
        Ok(self.handle.autolaunch().is_enabled()?)
    }

    fn set(&self, on: bool) -> Result<(), anyhow::Error> {
        let entry = self.handle.autolaunch();
        match on {
            true => entry.enable()?,
            false => entry.disable()?,
        }
        Ok(())
    }
}
