use std::sync::Arc;

use folium_lib::services::reports::Installation;
use parking_lot::Mutex;
use tauri_plugin_curia::curia::{Level, LogEvent, Sink};

// A logger that asks for the ID while a log call is made, as the ID itself makes one when it
// cannot be saved, with its lock held.
pub struct LockReader {
    pub installation: Arc<Installation>,
    pub seen: Arc<Mutex<Vec<Option<String>>>>,
}

impl Sink for LockReader {
    fn level(&self) -> Level {
        Level::Warn
    }

    fn emit(&self, _event: &LogEvent) {
        self.seen.lock().push(self.installation.try_id());
    }
}
