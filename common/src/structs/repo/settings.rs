use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use super::{Dye, RepoColor};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct RepoSettings {
    pub color: RepoColor,
    // The name of a `Dye`, or of a color of a later version. Without a known one `color` shows.
    #[serde(default)]
    pub dye: Option<String>,
    // The name of an icon, also one of a later version.
    #[serde(default)]
    pub icon: Option<String>,
    // A list that does not say is one where the person never turned sync on.
    #[serde(default)]
    pub sync_on: bool,
    pub sync_branch: Option<String>,
    pub sync_idle_secs: u32,
    pub commit_message: String,
    pub deletion_limit: u32,
    pub inbox_folder: String,
    // A list from before the pause was 5 minutes has no mark. Its 30 seconds become 5 minutes.
    #[serde(default)]
    #[ts(skip)]
    pub pause_moved: bool,
    // What a later version saved here. It stays in the list.
    #[serde(flatten)]
    #[ts(skip)]
    pub other: BTreeMap<String, Value>,
}

impl RepoSettings {
    // The pause in typing after which a note gets its version.
    pub const PAUSE_SECS: u32 = 300;
    const OLD_PAUSE_SECS: u32 = 30;

    // An older version reads only `color`, so it follows the dye.
    pub fn follow_dye(&mut self, dye: Option<String>) {
        if let Some(known) = dye.as_deref().and_then(Dye::of) {
            self.color = known.nearest();
        }
        self.dye = dye;
    }

    // Once for each list and backup from before the pause was 5 minutes: 30 was the default
    // then. A 30 that is chosen later has the mark, and stays.
    pub fn move_pause(secs: u32, moved: bool) -> u32 {
        match !moved && secs == Self::OLD_PAUSE_SECS {
            true => Self::PAUSE_SECS,
            false => secs,
        }
    }
}

impl Default for RepoSettings {
    fn default() -> Self {
        Self {
            color: RepoColor::default(),
            dye: None,
            icon: None,
            sync_on: false,
            sync_branch: None,
            sync_idle_secs: Self::PAUSE_SECS,
            commit_message: "Update {files} from {device}".to_string(),
            deletion_limit: 20,
            inbox_folder: "Inbox".to_string(),
            pause_moved: true,
            other: BTreeMap::new(),
        }
    }
}
