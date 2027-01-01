use serde::{Deserialize, Serialize};
use ts_rs::TS;

// A note that another program changed since it was last read.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct NoteChange {
    #[ts(type = "number")]
    pub at_ms: u64,
}
