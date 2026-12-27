use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct ResolvedLink {
    // None when no file matches.
    pub path: Option<String>,
    pub heading: Option<String>,
    pub choices: Vec<String>,
}
