use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::VersionPlace;

// One row of the history of a note: the versions of one writing session, seen as one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct NoteVersion {
    pub id: String,
    // The name that the note had then.
    pub path: String,
    #[ts(type = "number")]
    pub at_ms: u64,
    pub device: Option<String>,
    // The lines that differ from the version before the session.
    pub lines: u32,
    // No version of the note is before it.
    pub first: bool,
    // The oldest version of the session. None for a session of one.
    pub since: Option<VersionPlace>,
}
