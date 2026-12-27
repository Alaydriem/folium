use std::collections::HashMap;

use common::structs::sync::backend::StopFlag;
use parking_lot::Mutex;

// The runs that the system started, each with its own stop.
#[derive(Default)]
pub struct JobRuns {
    stops: Mutex<HashMap<String, StopFlag>>,
}

impl JobRuns {
    pub fn new() -> Self {
        Self::default()
    }

    // `id` names one try of one job. A stop that came first holds for this run.
    pub fn begin(&self, id: &str) -> StopFlag {
        self.stop_of(id)
    }

    // The system can say this from another thread, also before the run begins.
    pub fn stop(&self, id: &str) {
        self.stop_of(id).stop();
    }

    pub fn end(&self, id: &str) {
        self.stops.lock().remove(id);
    }

    fn stop_of(&self, id: &str) -> StopFlag {
        self.stops.lock().entry(id.to_string()).or_default().clone()
    }
}
