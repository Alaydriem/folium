use serde::{Deserialize, Serialize};
use ts_rs::TS;

// What happened to one part of a note, against the version before it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum TextChange {
    Same,
    Added,
    Removed,
}
