use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct TextEdit {
    // UTF-16 offsets in the text of the base version, also when a request holds more than one edit.
    // `to` is not part of the range. The edits of one request are in order of `from`, do not
    // overlap and never share a `from`.
    pub from: u32,
    pub to: u32,
    pub insert: String,
}
