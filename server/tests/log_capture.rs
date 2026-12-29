use std::sync::{Arc, Mutex};

use common::curia::{Level, LogEvent, Sink};

// Holds every log line, for a test to read.
pub struct LogCapture(pub Arc<Mutex<Vec<String>>>);

impl Sink for LogCapture {
    fn level(&self) -> Level {
        Level::Trace
    }

    fn emit(&self, event: &LogEvent) {
        self.0.lock().unwrap().push(format!("{event:?}"));
    }
}
