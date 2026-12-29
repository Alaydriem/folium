use serde::{Deserialize, Serialize};
use ts_rs::TS;

// One version of a note and the name that the note had in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct VersionPlace {
    pub id: String,
    pub path: String,
}
