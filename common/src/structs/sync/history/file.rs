use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::FileChange;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct HistoryFile {
    pub path: String,
    pub change: FileChange,
    // The old path of a renamed file.
    pub from: Option<String>,
}
