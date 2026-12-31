use serde::{Deserialize, Serialize};
use ts_rs::TS;

// What the page says about the folder of a file that is in no notebook.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct OutsideInfo {
    // The name of the top folder and the folders below it, joined with "/".
    pub shown: String,
    // The full folder of the file, as the system writes it.
    pub full: String,
    // The file is not on the disk. Both texts are then empty.
    pub gone: bool,
    // Folium has no folder for this id any more. Both texts are then empty.
    pub unknown: bool,
}
