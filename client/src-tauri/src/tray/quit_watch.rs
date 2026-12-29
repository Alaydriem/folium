use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

// Whether the page answered a Quit. A page that hangs, or whose process died, never does.
#[derive(Default)]
pub struct QuitWatch {
    asked: AtomicU64,
    taken: AtomicU64,
}

impl QuitWatch {
    pub const ANSWER: Duration = Duration::from_secs(5);

    pub fn new() -> Self {
        Self::default()
    }

    // The number of this Quit.
    pub fn ask(&self) -> u64 {
        self.asked.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn taken(&self, number: u64) {
        self.taken.fetch_max(number, Ordering::SeqCst);
    }

    pub fn unanswered(&self, number: u64) -> bool {
        self.taken.load(Ordering::SeqCst) < number
    }
}
