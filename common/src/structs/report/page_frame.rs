use serde::{Deserialize, Serialize};
use ts_rs::TS;

// One line of the stack of an error of the page, as the page read it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct PageFrame {
    // The address of the script that the page loaded.
    pub file: String,
    pub line: u32,
    pub column: u32,
    // None for a function with no name.
    pub function: Option<String>,
}
