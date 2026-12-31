use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::response::LinkPlace;

// A file that the system handed over, as the page can open it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum OpenedFile {
    Found { place: LinkPlace },
    // It went before the page asked for it.
    Gone { name: String },
    // It is there, and Folium could not open it.
    Failed { name: String },
}
