use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::sync::version::{VersionPlace, VersionText};

// What one sync did to one file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct HistoryChange {
    // The version right before the sync, under the name the file had then. None when the sync
    // added the file, or that version is not on this device.
    pub before: Option<VersionPlace>,
    pub after: VersionPlace,
    // The changed words of a note. None for another file.
    pub text: Option<VersionText>,
    // Whether the file is there now.
    pub present: bool,
}
