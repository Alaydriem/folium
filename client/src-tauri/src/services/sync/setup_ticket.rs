use std::collections::HashMap;

use common::structs::sync::backend::StopFlag;
use parking_lot::Mutex;

// The one setup of sync that runs for a repo. It ends when this goes.
pub(crate) struct SetupTicket<'a> {
    running: &'a Mutex<HashMap<String, StopFlag>>,
    repo_id: String,
    stop: StopFlag,
}

impl<'a> SetupTicket<'a> {
    // None while another setup of the same repo runs.
    pub fn take(running: &'a Mutex<HashMap<String, StopFlag>>, repo_id: &str) -> Option<Self> {
        let mut held = running.lock();
        if held.contains_key(repo_id) {
            return None;
        }
        let stop = StopFlag::new();
        held.insert(repo_id.to_string(), stop.clone());
        Some(Self {
            running,
            repo_id: repo_id.to_string(),
            stop,
        })
    }

    pub fn stop(&self) -> StopFlag {
        self.stop.clone()
    }
}

impl Drop for SetupTicket<'_> {
    fn drop(&mut self) {
        self.running.lock().remove(&self.repo_id);
    }
}
