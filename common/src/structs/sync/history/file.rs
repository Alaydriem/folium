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
    // The changed lines of a note. Only the first files of a sync have it. A renamed file whose
    // content is the same has 0, whatever its kind and its place in the list.
    pub lines: Option<u32>,
}
