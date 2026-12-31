use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{LookColor, LookIcon};

// None for a value that nobody set, and for one that only a newer version knows.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct FolderLook {
    pub icon: Option<LookIcon>,
    pub color: Option<LookColor>,
    // The list of files leaves the folder out. All else still has it.
    pub hidden: bool,
}
