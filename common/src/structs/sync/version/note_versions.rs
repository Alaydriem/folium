use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{NoteVersion, UnkeptText};

// The versions of one note, newest first.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct NoteVersions {
    pub versions: Vec<NoteVersion>,
    // There are older versions than the ones asked for.
    pub more: bool,
    // Older versions are not on this device.
    pub cut: bool,
    // Text on disk that no version holds.
    pub unkept: Option<UnkeptText>,
}
