use std::time::{Duration, Instant};

use parking_lot::Mutex;

use super::SessionWait;
use super::session_round::SessionRound;

// When the end of a session waits for the page. Windows asks each window in turn, and all of
// them share one wait, so that a page that does not answer costs the limit one time.
#[derive(Default)]
pub struct SessionSave {
    round: Mutex<SessionRound>,
}

impl SessionSave {
    // Windows shows that an app holds up the shutdown after 5 s.
    pub const LIMIT: Duration = Duration::from_secs(3);
    // A question that comes later than this belongs to another end of the session.
    pub const ROUND: Duration = Duration::from_secs(10);

    pub fn new() -> Self {
        Self::default()
    }

    // `ending` is the last word of Windows: what was typed since the question is saved too.
    // None when there is nothing to wait for.
    pub fn ask(&self, now: Instant, ending: bool) -> Option<SessionWait> {
        let mut round = self.round.lock();
        let current = round
            .started
            .filter(|started| now.duration_since(*started) < Self::ROUND);
        let (started, tell) = match current {
            Some(started) if !(ending && round.saved) => {
                if round.saved || now >= started + Self::LIMIT {
                    return None;
                }
                (started, false)
            }
            _ => {
                round.number += 1;
                round.started = Some(now);
                round.saved = false;
                (now, true)
            }
        };
        Some(SessionWait {
            round: round.number,
            tell,
            deadline: started + Self::LIMIT,
        })
    }

    // The page has saved what it can. A late answer to an earlier round counts for nothing.
    pub fn saved(&self, number: u64) {
        let mut round = self.round.lock();
        if round.number == number {
            round.saved = true;
        }
    }

    pub fn done(&self) -> bool {
        self.round.lock().saved
    }

    pub fn waiting(&self, now: Instant) -> bool {
        let round = self.round.lock();
        !round.saved
            && round
                .started
                .is_some_and(|started| now < started + Self::LIMIT)
    }

    // The session goes on after all.
    pub fn cancelled(&self) {
        self.round.lock().started = None;
    }
}
