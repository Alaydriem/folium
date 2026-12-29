use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct UnkeptText {
    // The time of the file on disk.
    #[ts(type = "number")]
    pub at_ms: u64,
    // The lines that differ from the newest version.
    pub lines: u32,
}
