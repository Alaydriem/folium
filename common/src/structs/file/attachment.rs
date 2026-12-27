use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct Attachment {
    pub path: String,
    // The whole text to put in the note, with brackets.
    pub insert: String,
}
