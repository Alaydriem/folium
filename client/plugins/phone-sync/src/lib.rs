use tauri::Runtime;
use tauri::plugin::{Builder, TauriPlugin};

// Brings the Kotlin code into the Android project. The app calls that code itself, because it
// also runs when Tauri does not.
pub struct PhoneSync;

impl PhoneSync {
    pub fn init<R: Runtime>() -> TauriPlugin<R> {
        Builder::new("phone-sync").build()
    }
}
