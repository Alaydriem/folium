use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum SearchKind {
    Note,
    // Every file that is no note.
    Artifact,
    Notebook,
    // Where a move can go.
    Folder,
}

impl SearchKind {
    // What a request that names no kind asks for.
    pub fn files() -> Vec<Self> {
        vec![Self::Note, Self::Artifact]
    }
}
