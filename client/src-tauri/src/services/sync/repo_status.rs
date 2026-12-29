use common::structs::{SyncState, SyncTrouble};

use super::run_outcome::RunOutcome;

// What is known of one repo while the app runs.
#[derive(Default)]
pub(crate) struct RepoStatus {
    pub running: bool,
    pub outcome: Option<RunOutcome>,
    pub published: Option<SyncState>,
    // What the page was told last, or read last.
    pub trouble: Option<SyncTrouble>,
    // Whether the repo has no address. None until its git config was read.
    pub local: Option<bool>,
}
