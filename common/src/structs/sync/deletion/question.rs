use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::FolderCount;
use crate::structs::sync::IgnoreRule;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct DeletionQuestion {
    pub incoming: bool,
    pub count: u32,
    pub still_on_disk: u32,
    pub folders: Vec<FolderCount>,
    pub rule: Option<IgnoreRule>,
}
