use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::LinkPlace;

// What a link from another app leads to on this device.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum LinkAnswer {
    Found {
        place: LinkPlace,
    },
    // Each of several notebooks of one name has the file.
    Several {
        notebook: String,
        name: String,
        places: Vec<LinkPlace>,
    },
    NoFile {
        notebook: String,
        name: String,
    },
    NoNotebook {
        notebook: String,
    },
    // The text is no link that Folium knows.
    Unreadable,
}
