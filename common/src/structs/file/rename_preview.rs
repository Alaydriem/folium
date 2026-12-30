use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::UnreadNote;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct RenamePreview {
    pub from: String,
    pub to: String,
    pub notes: u32,
    pub links: u32,
    // The notes among them that do not move themselves, by the path that they have. A move of
    // several counts each of them once.
    pub others: Vec<String>,
    // The notes that need a change and cannot be changed, by the path that they have: those that
    // link to the file, and those that move with it and have links of their own to change. The
    // rename does not go on while there is one.
    pub locked: Vec<String>,
    // The rename goes on only when the operator accepts each of these.
    pub unread: Vec<UnreadNote>,
}
