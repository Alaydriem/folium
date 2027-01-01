use std::time::{Duration, Instant};

use common::structs::sync::backend::CloneStep;
use common::structs::{AppEvent, CloneProgress};
use parking_lot::Mutex;

use super::meter_state::MeterState;
use crate::events::EventBus;

// Tells the page how far a clone is, and not more often than it can show.
pub struct CloneMeter {
    events: EventBus,
    clone_id: String,
    name: String,
    state: Mutex<MeterState>,
}

impl CloneMeter {
    const PAUSE: Duration = Duration::from_millis(100);

    pub fn new(events: EventBus, clone_id: String, name: String) -> Self {
        Self {
            events,
            clone_id,
            name,
            state: Mutex::new(MeterState::default()),
        }
    }

    // Never blocks on anything but its own short lock.
    pub fn report(&self, step: CloneStep) {
        let mut state = self.state.lock();
        state.bytes = state.bytes.max(step.bytes);
        let before = state.latest;
        // The transfer goes on to report objects while it unpacks them.
        if before.is_some_and(|before| step.phase < before.phase) {
            return;
        }
        let new_phase = before.is_none_or(|before| step.phase != before.phase);
        if new_phase {
            self.flush(&mut state);
        }
        state.latest = Some(step);
        state.waiting = true;
        if new_phase
            || state
                .sent_at
                .is_none_or(|sent| sent.elapsed() >= Self::PAUSE)
        {
            self.flush(&mut state);
        }
    }

    // The size of the git data that came until now.
    pub fn bytes(&self) -> u64 {
        self.state.lock().bytes
    }

    // Sends the last step, if it still waits.
    pub fn finish(&self) {
        self.flush(&mut self.state.lock());
    }

    fn flush(&self, state: &mut MeterState) {
        let Some(step) = state.latest.filter(|_| state.waiting) else {
            return;
        };
        state.waiting = false;
        state.sent_at = Some(Instant::now());
        self.events.publish(AppEvent::CloneProgress(CloneProgress {
            clone_id: self.clone_id.clone(),
            name: self.name.clone(),
            phase: step.phase,
            done: step.done,
            total: step.total,
            bytes: step.bytes,
        }));
    }
}
