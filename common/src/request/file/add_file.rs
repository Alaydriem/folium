use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::file::RepoPath;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct AddFileRequest {
    // None is the top of the repo.
    #[ts(type = "string | null")]
    pub folder: Option<RepoPath>,
    // The folders below `folder` that hold the file, as another program named them.
    pub within: Vec<String>,
    pub name: String,
    pub data_base64: String,
}
