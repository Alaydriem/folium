use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::ClonePhase;

// How far one clone is. It holds no address and no login.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct CloneProgress {
    pub clone_id: String,
    // The name that the new repo gets.
    pub name: String,
    pub phase: ClonePhase,
    pub done: u32,
    // Zero when there is no number yet.
    pub total: u32,
    // What came over the network so far.
    #[ts(type = "number")]
    pub bytes: u64,
}
