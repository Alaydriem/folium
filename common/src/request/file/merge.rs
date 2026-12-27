use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::file::{LineEnd, RepoPath};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct MergeRequest {
    #[ts(type = "string")]
    pub path: RepoPath,
    pub base_text: String,
    pub my_text: String,
    // As the `Document` had them.
    pub line_end: LineEnd,
    pub bom: bool,
}
