use serde::{Deserialize, Serialize};
use ts_rs::TS;

// What a folder is, before it joins the list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct FolderCheck {
    pub git: bool,
    // It has a remote and a branch, so sync can be on.
    pub remote: bool,
    // A folder above it is a git folder.
    pub inside: bool,
}
