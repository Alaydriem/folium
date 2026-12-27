use common::structs::TroubleKind;
use serde::{Deserialize, Serialize};

// Work of one repo that is not on the server.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Unsent {
    // The oldest change that was not sent.
    pub since_ms: u64,
    // Goes up with each change, so a sync can tell whether one came after it read the files. It is
    // never below the time, so a new mark does not get the number of one that is gone.
    pub change: u64,
    // As the last sync counted them. 0 before the first count.
    pub files: u32,
    // Tries in a row that ended with an unknown fault.
    pub tries: u32,
    // No try in the background makes sense until the person acts or Folium starts.
    pub hold: bool,
    // The trouble that a notice on the phone already told.
    pub told: Option<TroubleKind>,
    // When the system shows a notice by itself. 0 when none is planned.
    pub planned_ms: u64,
}
