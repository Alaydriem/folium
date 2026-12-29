use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use tokio::time::Instant;

use crate::Attempts;

// Closes for an address that tries one wrong code after the other.
#[derive(Default)]
pub struct Door {
    memory: Mutex<(HashMap<IpAddr, Attempts>, Option<Instant>)>,
}

impl Door {
    // The most addresses that are remembered. While the memory is full, an address that
    // is not in it gets through uncounted, so that nobody can close the door for others.
    const CAP: usize = 10_000;
    // A full memory is searched for what can go at most this often.
    const SWEEP_GAP: Duration = Duration::from_secs(10);

    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_closed(&self, address: IpAddr) -> bool {
        let now = Instant::now();
        let memory = self.memory(now);
        memory
            .0
            .get(&address)
            .is_some_and(|attempts| attempts.is_closed(now))
    }

    pub fn wrong(&self, address: IpAddr) {
        let now = Instant::now();
        let mut memory = self.memory(now);
        if memory.0.len() < Self::CAP || memory.0.contains_key(&address) {
            memory.0.entry(address).or_default().wrong(now);
        }
    }

    fn memory(&self, now: Instant) -> MutexGuard<'_, (HashMap<IpAddr, Attempts>, Option<Instant>)> {
        let mut memory = self.memory.lock().unwrap_or_else(PoisonError::into_inner);
        let (addresses, swept) = &mut *memory;
        if addresses.len() >= Self::CAP && swept.is_none_or(|at| now - at >= Self::SWEEP_GAP) {
            addresses.retain(|_, attempts| !attempts.is_idle(now));
            *swept = Some(now);
        }
        memory
    }
}
