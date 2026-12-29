use std::collections::HashSet;

use parking_lot::Mutex;

// The one download of a waiting repo. It ends when this goes.
pub(super) struct WaitingClaim<'a> {
    claimed: &'a Mutex<HashSet<String>>,
    id: String,
}

impl<'a> WaitingClaim<'a> {
    // None while another download of the same repo runs.
    pub fn take(claimed: &'a Mutex<HashSet<String>>, id: &str) -> Option<Self> {
        claimed.lock().insert(id.to_string()).then(|| Self {
            claimed,
            id: id.to_string(),
        })
    }
}

impl Drop for WaitingClaim<'_> {
    fn drop(&mut self) {
        self.claimed.lock().remove(&self.id);
    }
}
