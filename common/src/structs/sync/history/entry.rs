use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::HistoryFile;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct HistoryEntry {
    pub id: String,
    #[ts(type = "number")]
    pub at_ms: u64,
    pub device: Option<String>,
    pub message: String,
    pub files: Vec<HistoryFile>,
}
