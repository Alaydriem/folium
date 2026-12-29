use serde::{Deserialize, Serialize};
use ts_rs::TS;

// A picture was made with no one asking for it, or it turned out that none can be made.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct PreviewTaken {
    pub repo_id: String,
    pub path: String,
    // When the pictured file had last changed, as the list tells it.
    #[ts(type = "number")]
    pub modified_ms: u64,
    // None when no picture can be made: the card then shows the drawing.
    pub address: Option<String>,
}
