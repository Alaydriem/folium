use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{Conflict, DeletionQuestion};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum SyncState {
    Off,
    Idle {
        #[ts(type = "number | null")]
        at_ms: Option<u64>,
        // The repo has no address, so its versions are only on this device.
        local: bool,
    },
    Running,
    Offline {
        #[ts(type = "number | null")]
        at_ms: Option<u64>,
        // Files that are not on the server.
        unsent: u32,
    },
    Paused {
        reason: String,
    },
    NeedsYou {
        deletions: Option<DeletionQuestion>,
        conflicts: Vec<Conflict>,
        // Git config names no author, and the app settings hold none.
        author_missing: bool,
    },
    Failed {
        message: String,
        // The remote refused the token, so the page offers to set a new one.
        needs_token: bool,
    },
}
