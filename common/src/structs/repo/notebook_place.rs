use serde::{Deserialize, Serialize};
use ts_rs::TS;

// The folder that a new notebook would get.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct NotebookPlace {
    pub root: String,
    // The folder as the page says it: the one around it and its own name.
    pub shown: String,
}
