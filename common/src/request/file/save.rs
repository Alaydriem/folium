use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::file::{RepoPath, TextEdit};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SaveRequest {
    #[ts(type = "string")]
    pub path: RepoPath,
    pub base_version: String,
    pub edits: Vec<TextEdit>,
}
