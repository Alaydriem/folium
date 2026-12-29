use std::collections::VecDeque;

use tokio::time::Instant;

use crate::Limits;

// The wrong codes of one address.
#[derive(Default)]
pub struct Attempts {
    wrong: VecDeque<Instant>,
    closed_until: Option<Instant>,
}

impl Attempts {
    pub fn is_closed(&self, now: Instant) -> bool {
        self.closed_until.is_some_and(|until| now < until)
    }

    pub fn wrong(&mut self, now: Instant) {
        self.wrong.push_back(now);
        self.forget_old(now);
        if self.wrong.len() >= Limits::WRONG_CODES {
            self.wrong.clear();
            self.closed_until = Some(now + Limits::DOOR_CLOSED);
        }
    }

    pub fn is_idle(&mut self, now: Instant) -> bool {
        self.forget_old(now);
        self.wrong.is_empty() && !self.is_closed(now)
    }

    fn forget_old(&mut self, now: Instant) {
        while self
            .wrong
            .front()
            .is_some_and(|at| now - *at >= Limits::WRONG_CODE_TIME)
        {
            self.wrong.pop_front();
        }
    }
}
