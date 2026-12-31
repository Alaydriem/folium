use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{LookColor, LookIcon};
use crate::structs::RepoPath;

// One value of one folder, so that the other value stays as it is in the file. None and false clear it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum FolderLookChange {
    Icon {
        path: RepoPath,
        icon: Option<LookIcon>,
    },
    Color {
        path: RepoPath,
        color: Option<LookColor>,
    },
    Hidden {
        path: RepoPath,
        hidden: bool,
    },
}
