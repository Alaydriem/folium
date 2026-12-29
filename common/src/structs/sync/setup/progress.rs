use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::SetupPhase;

// It holds no address and no login.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SetupProgress {
    pub repo_id: String,
    pub phase: SetupPhase,
    // Pieces of git that are sent, of `total`. Zero while there is no number.
    pub done: u32,
    pub total: u32,
}
