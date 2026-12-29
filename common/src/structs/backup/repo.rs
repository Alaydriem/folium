use serde::{Deserialize, Serialize};

use crate::structs::RepoColor;

// A repo that can be downloaded again. It holds no login and no folder. One that waits for its
// download has this form too.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct BackupRepo {
    pub id: String,
    pub name: String,
    pub address: String,
    pub branch: Option<String>,
    pub color: RepoColor,
    #[serde(default)]
    pub dye: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    pub sync_on: bool,
    pub sync_idle_secs: u32,
    pub commit_message: String,
    pub deletion_limit: u32,
    pub inbox_folder: String,
    // A backup from before the pause was 5 minutes has no mark.
    #[serde(default)]
    pub pause_moved: bool,
}
