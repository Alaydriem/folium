use std::sync::Arc;

use common::structs::sync::backend::StopFlag;
use parking_lot::Mutex;

use super::{MainThread, TimeSlot};

// The time after the app left the screen. Each round has its own slot, so a late end of one
// round cannot end the next one.
#[derive(Default)]
pub(crate) struct BackgroundTime {
    slot: Mutex<Option<Arc<TimeSlot>>>,
}

impl BackgroundTime {
    pub(crate) fn new() -> Self {
        Self::default()
    }

    pub(crate) fn begin(&self, stop: StopFlag) {
        let slot = TimeSlot::new_shared(stop);
        let old = self.slot.lock().replace(slot.clone());
        MainThread::run(move |main| {
            slot.begin(main);
            if let Some(old) = old {
                old.end(main);
            }
        });
    }

    pub(crate) fn end(&self) {
        let slot = self.slot.lock().take();
        if let Some(slot) = slot {
            MainThread::run(move |main| slot.end(main));
        }
    }
}
