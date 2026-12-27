use std::sync::atomic::AtomicBool;

use parking_lot::Mutex;

use super::repo_status::RepoStatus;

#[derive(Default)]
pub(crate) struct RepoSlot {
    // Held by one sync or one answer at a time.
    pub gate: tokio::sync::Mutex<()>,
    pub status: Mutex<RepoStatus>,
    // What a stop of an earlier process cut off is repaired.
    pub repaired: AtomicBool,
}
