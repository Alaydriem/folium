use std::time::Duration;

use tokio::time::Instant;

use super::Schedule;

// Typing that no sync has covered yet.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Typing {
    first: Instant,
    last: Instant,
}

impl Typing {
    // A save, after the typing that waits already.
    pub fn save(before: Option<Self>, now: Instant) -> Self {
        Self {
            first: before.map_or(now, |typing| typing.first),
            last: now,
        }
    }

    // Once the person stops for the pause, and after the limit when they never do.
    pub fn due(&self, pause: Duration) -> Instant {
        (self.last + pause).min(self.first + Schedule::TYPING_LIMIT)
    }
}
