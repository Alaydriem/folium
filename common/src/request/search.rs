use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::search::{SearchField, SearchKind};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SearchRequest {
    pub query: String,
    pub repo_ids: Vec<String>,
    // Only the files under this folder.
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default = "SearchKind::files")]
    pub kinds: Vec<SearchKind>,
    #[serde(default = "SearchField::all")]
    pub fields: Vec<SearchField>,
    // The note that asks. Its folder comes first among equal hits.
    #[serde(default)]
    pub from_path: Option<String>,
    // The most hits to answer with. 0 means all.
    #[serde(default)]
    pub limit: u32,
    // The paths that would move. A folder that can take none of them is left out.
    #[serde(default)]
    pub moving: Vec<String>,
}
