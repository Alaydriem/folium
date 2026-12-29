use serde::{Deserialize, Serialize};
use ts_rs::TS;

// What bringing back a version did. The id is of the trash item that holds the replaced text,
// and is None when no text was replaced.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct BroughtBack {
    pub trash_id: Option<String>,
}
