use std::time::Instant;

// One wait for the page to save before the end of a session.
pub struct SessionWait {
    pub round: u64,
    // The page is told once in a round.
    pub tell: bool,
    pub deadline: Instant,
}
