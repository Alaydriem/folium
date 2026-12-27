use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use common::structs::sync::backend::StopFlag;
use parking_lot::Mutex;
use uuid::Uuid;

use super::clone_slot::CloneSlot;

// The place of one clone on the board, which it leaves when this is dropped.
pub(crate) struct CloneTicket {
    running: Arc<Mutex<HashMap<Uuid, CloneSlot>>>,
    key: Uuid,
    stop: StopFlag,
}

impl CloneTicket {
    pub fn new(running: Arc<Mutex<HashMap<Uuid, CloneSlot>>>, key: Uuid, stop: StopFlag) -> Self {
        Self { running, key, stop }
    }

    pub fn stop(&self) -> StopFlag {
        self.stop.clone()
    }

    pub fn hold(&self, root: &Path) {
        if let Some(slot) = self.running.lock().get_mut(&self.key) {
            slot.root = Some(root.to_path_buf());
        }
    }
}

impl Drop for CloneTicket {
    fn drop(&mut self) {
        self.running.lock().remove(&self.key);
    }
}
