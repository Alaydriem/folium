use serde::{Deserialize, Serialize};
use ts_rs::TS;

// A note that could not be read, so a rename cannot say whether it links to what moves.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct UnreadNote {
    pub path: String,
    pub reason: String,
}
