use std::time::Duration;

// When the waiting reports are sent.
#[derive(Debug, Clone, Copy)]
pub struct SendTimes {
    // After the start, so that the start itself is not slowed. Not kept when a crash waits.
    pub first: Duration,
    // After each round, for what could not be sent and for errors of this run.
    pub again: Duration,
}

impl Default for SendTimes {
    fn default() -> Self {
        Self {
            first: Duration::from_secs(10),
            again: Duration::from_secs(60 * 60),
        }
    }
}
