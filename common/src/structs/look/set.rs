use serde::{Deserialize, Serialize};
use ts_rs::TS;

// A folder that the library shows as one artifact.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct SetLook {
    // A file below the folder.
    pub cover: Option<String>,
}
