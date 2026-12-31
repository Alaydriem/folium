pub mod note_links;
pub mod resolved;

pub use note_links::NoteLinks;
pub use resolved::ResolvedLink;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::response::LinkPlace;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct Link {
    pub from_path: String,
    // None when no file matches.
    pub to_path: Option<String>,
    // The whole link as written, `[[a|b]]` or `[t](a.md)`. `resolve_link` takes the same form.
    pub raw: String,
    // UTF-16 offsets in `Document.text` of the note that holds the link; `end` is not part of it.
    pub start: u32,
    pub end: u32,
    pub sentence: String,
    // The equal matches, when the operator has to pick one.
    pub choices: Vec<String>,
    // For a file in no notebook: the note of a notebook that the link goes to. `to_path` is then
    // None.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub place: Option<LinkPlace>,
}
