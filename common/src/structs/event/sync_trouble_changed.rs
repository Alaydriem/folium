use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::sync::SyncTrouble;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SyncTroubleChanged {
    pub repo_id: String,
    // None when the trouble ended.
    pub trouble: Option<SyncTrouble>,
}
