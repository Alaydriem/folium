use std::collections::{HashMap, VecDeque};

use tokio::time::Instant;

use super::ChannelName;
use crate::Limits;

// How much one person has rung in the last minute, and what waits for room.
#[derive(Default)]
pub struct Allowance {
    used: VecDeque<Instant>,
    // In the order of arrival, one entry for each channel, with the devices that rang
    // and their person.
    pub waiting: VecDeque<(ChannelName, HashMap<i64, i64>)>,
    // Whether a task sends what waits.
    pub draining: bool,
}

impl Allowance {
    // Counts one ring, when there is room for it.
    pub fn take(&mut self, now: Instant) -> bool {
        while self
            .used
            .front()
            .is_some_and(|at| now - *at >= Limits::RING_TIME)
        {
            self.used.pop_front();
        }
        let room = self.used.len() < Limits::RINGS;
        if room {
            self.used.push_back(now);
        }
        room
    }

    // When the oldest ring stops counting.
    pub fn free_at(&self) -> Instant {
        self.used
            .front()
            .map_or_else(Instant::now, |at| *at + Limits::RING_TIME)
    }
}
