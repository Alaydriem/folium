use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{FolderLook, SetLook};

// How the entries of a repo look. A path can name an entry that is gone.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct LookData {
    pub folders: BTreeMap<String, FolderLook>,
    pub pins: Vec<String>,
    // The picture of a note, by the path of the note.
    pub covers: BTreeMap<String, String>,
    // The folders that are one artifact, by the path of the folder.
    pub sets: BTreeMap<String, SetLook>,
}
