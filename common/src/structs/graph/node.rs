use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct GraphNode {
    pub path: String,
    pub title: String,
    pub folder: String,
    pub links: u32,
}
