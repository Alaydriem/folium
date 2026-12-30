use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum EntryKind {
    Folder,
    Note,
    Artifact,
    Image,
    Pdf,
    Text,
    Other,
}
