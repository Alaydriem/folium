use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum SearchField {
    Title,
    Folder,
    Text,
}

impl SearchField {
    // What a request that names no field asks for.
    pub fn all() -> Vec<Self> {
        vec![Self::Title, Self::Folder, Self::Text]
    }
}
