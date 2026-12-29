use std::time::Duration;

// How long the connection to the sync server waits. The tests use short times.
#[derive(Debug, Clone, Copy)]
pub struct RelayTimes {
    // With no line for this long, the connection is over.
    pub silence: Duration,
    pub first_wait: Duration,
    pub longest_wait: Duration,
    // Between two looks at one repo that the server asks for.
    pub ring_gap: Duration,
    // Before a ring that failed is tried again. The server holds a second ring of a channel
    // for this long.
    pub ring_retry: Duration,
    // For the answer to a ring.
    pub answer: Duration,
    // A connection that lasted this long was good, so the waits start small again.
    pub steady: Duration,
}

impl RelayTimes {
    // The wait doubles with each try that failed.
    pub fn wait(&self, failures: u32) -> Duration {
        self.first_wait
            .saturating_mul(1 << failures.min(20))
            .min(self.longest_wait)
    }
}

impl Default for RelayTimes {
    fn default() -> Self {
        Self {
            silence: Duration::from_secs(90),
            first_wait: Duration::from_secs(5),
            longest_wait: Duration::from_secs(10 * 60),
            ring_gap: Duration::from_secs(10),
            ring_retry: Duration::from_secs(60),
            answer: Duration::from_secs(20),
            steady: Duration::from_secs(30),
        }
    }
}
