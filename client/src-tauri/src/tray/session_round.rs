use std::time::Instant;

// What is known of the end of a session that was last asked about.
#[derive(Default)]
pub(super) struct SessionRound {
    pub number: u64,
    pub started: Option<Instant>,
    pub saved: bool,
}
