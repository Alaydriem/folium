use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::search::{FolderHit, SearchHit};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SearchResponse {
    pub hits: Vec<SearchHit>,
    // How many were found in all, which can be more than `hits` holds.
    pub found: u32,
    pub matches: u32,
    pub notes: u32,
    // The ids of the notebooks whose name was found.
    pub notebooks: Vec<String>,
    // The limit of the request does not cut them.
    pub folders: Vec<FolderHit>,
}
