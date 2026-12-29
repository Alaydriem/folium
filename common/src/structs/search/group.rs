use serde::{Deserialize, Serialize};
use ts_rs::TS;

// The part of the list that a hit is shown in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum SearchGroup {
    Name,
    Text,
    Folder,
}
