use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::file::Document;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct MergeOutcome {
    pub document: Document,
    pub kept_beside: Option<String>,
}
