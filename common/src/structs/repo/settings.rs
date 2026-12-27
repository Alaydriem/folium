use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::RepoColor;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct RepoSettings {
    pub color: RepoColor,
    // A list that does not say is one where the person never turned sync on.
    #[serde(default)]
    pub sync_on: bool,
    pub sync_branch: Option<String>,
    pub sync_idle_secs: u32,
    pub commit_message: String,
    pub deletion_limit: u32,
    pub inbox_folder: String,
}

impl Default for RepoSettings {
    fn default() -> Self {
        Self {
            color: RepoColor::default(),
            sync_on: false,
            sync_branch: None,
            sync_idle_secs: 30,
            commit_message: "Update {files} from {device}".to_string(),
            deletion_limit: 20,
            inbox_folder: "Inbox".to_string(),
        }
    }
}
