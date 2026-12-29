use std::time::{Duration, Instant};

use common::structs::{AppEvent, SetupPhase, SetupProgress};
use parking_lot::Mutex;

use crate::events::EventBus;

// Tells the page how far a setup is, and not more often than it can show.
pub(crate) struct SetupMeter {
    events: EventBus,
    // The step that was seen last, when one was sent, and whether the step still waits.
    state: Mutex<(SetupProgress, Option<Instant>, bool)>,
    // A transfer that was left behind can still report.
    over: Mutex<bool>,
}

impl SetupMeter {
    const PAUSE: Duration = Duration::from_millis(100);

    pub fn new(events: EventBus, repo_id: String) -> Self {
        let start = SetupProgress {
            repo_id,
            phase: SetupPhase::Reaching,
            done: 0,
            total: 0,
        };
        Self {
            events,
            state: Mutex::new((start, None, false)),
            over: Mutex::new(false),
        }
    }

    // A new phase is told at once.
    pub fn report(&self, phase: SetupPhase, done: u32, total: u32) {
        let over = self.over.lock();
        let mut state = self.state.lock();
        if *over || phase < state.0.phase {
            return;
        }
        let new_phase = phase != state.0.phase || state.1.is_none();
        if new_phase {
            self.flush(&mut state);
        }
        state.0.phase = phase;
        state.0.done = done;
        state.0.total = total;
        state.2 = true;
        if new_phase || state.1.is_none_or(|sent| sent.elapsed() >= Self::PAUSE) {
            self.flush(&mut state);
        }
    }

    // Sends the last step, if it still waits, and nothing after it.
    pub fn finish(&self) {
        let mut over = self.over.lock();
        self.flush(&mut self.state.lock());
        *over = true;
    }

    fn flush(&self, state: &mut (SetupProgress, Option<Instant>, bool)) {
        if !state.2 {
            return;
        }
        state.2 = false;
        state.1 = Some(Instant::now());
        self.events.publish(AppEvent::SyncSetup(state.0.clone()));
    }
}
