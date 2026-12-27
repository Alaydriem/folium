pub mod kind;

pub use kind::TroubleKind;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

// Why the changes of a repo do not reach the server without the person.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SyncTrouble {
    pub kind: TroubleKind,
    // Files that are not on the server. 0 when nobody counted them.
    pub unsent: u32,
    pub reason: String,
}
