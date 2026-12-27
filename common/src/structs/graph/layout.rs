use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::PlacedNode;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct GraphLayout {
    pub placed: Vec<PlacedNode>,
    pub left_out: Vec<String>,
    // Where the copy of a damaged layout file is. Set only when the layout could not be read.
    pub damaged_copy: Option<String>,
}
