use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::sync::SyncState;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SyncStateChanged {
    pub repo_id: String,
    pub state: SyncState,
}
