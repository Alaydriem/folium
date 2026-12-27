use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::file::EntryKind;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SearchHit {
    pub repo_id: String,
    pub path: String,
    pub title: String,
    pub kind: EntryKind,
    pub name_match: bool,
    pub matches: u32,
    pub excerpt: String,
    // Where the first match of the excerpt is in `Document.text`. None when only the name matches.
    pub at: Option<u32>,
    // UTF-16 offsets in `excerpt`.
    pub ranges: Vec<(u32, u32)>,
}
