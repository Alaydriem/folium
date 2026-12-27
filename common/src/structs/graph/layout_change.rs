use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::PlacedNode;

// What the operator did to the graph layout. Only this goes into the file, so a change that came in
// by sync since the page read it stays.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct GraphLayoutChange {
    // Notes that were put somewhere.
    pub placed: Vec<PlacedNode>,
    // Notes that may move again.
    pub released: Vec<String>,
    // Folders that were left out.
    pub left_out: Vec<String>,
    // Folders that are shown again.
    pub shown: Vec<String>,
}
