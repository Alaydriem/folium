use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use common::structs::sync::backend::StopFlag;
use parking_lot::Mutex;
use uuid::Uuid;

use super::clone_slot::CloneSlot;
use super::clone_ticket::CloneTicket;

// The clones that run, so that each can be canceled and no other repo takes its folder.
#[derive(Default)]
pub(crate) struct CloneBoard {
    running: Arc<Mutex<HashMap<Uuid, CloneSlot>>>,
}

impl CloneBoard {
    pub fn open(&self, clone_id: &str) -> CloneTicket {
        let (key, stop) = (Uuid::new_v4(), StopFlag::new());
        self.running.lock().insert(
            key,
            CloneSlot {
                clone_id: clone_id.to_string(),
                stop: stop.clone(),
                root: None,
            },
        );
        CloneTicket::new(self.running.clone(), key, stop)
    }

    pub fn cancel(&self, clone_id: &str) {
        for slot in self.running.lock().values() {
            if !clone_id.is_empty() && slot.clone_id == clone_id {
                slot.stop.stop();
            }
        }
    }

    pub fn roots(&self) -> Vec<PathBuf> {
        self.running
            .lock()
            .values()
            .filter_map(|slot| slot.root.clone())
            .collect()
    }
}
