use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::search::SearchHit;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SearchResponse {
    pub hits: Vec<SearchHit>,
    pub matches: u32,
    pub notes: u32,
}
