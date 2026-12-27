use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::file::Document;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum SaveOutcome {
    Saved {
        version: String,
        #[ts(type = "number")]
        modified_ms: u64,
    },
    DiskChanged {
        document: Document,
    },
    // The file is not there any more. Nothing was written.
    Missing,
}
