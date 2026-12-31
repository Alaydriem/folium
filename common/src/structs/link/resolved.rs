use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::response::LinkPlace;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct ResolvedLink {
    // None when no file matches.
    pub path: Option<String>,
    pub heading: Option<String>,
    pub choices: Vec<String>,
    // The notes of the notebooks that a link of an outside file names. Empty inside a notebook.
    pub places: Vec<LinkPlace>,
}
