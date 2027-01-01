use serde::{Deserialize, Serialize};
use ts_rs::TS;

// What bringing back the text that was last read did. The id is of the trash item that holds the
// replaced text, and is None when no text was replaced. The version is that of the written bytes.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct OldTextBack {
    pub trash_id: Option<String>,
    pub version: String,
}
