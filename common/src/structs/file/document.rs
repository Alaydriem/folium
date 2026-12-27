use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::LineEnd;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct Document {
    pub path: String,
    // CRLF, CR and LF are each one LF here, and there is no byte order mark. Every offset into a
    // note (`TextEdit`, `Link`, `SearchHit::at`) counts UTF-16 units of this text, and an end is
    // not part of its range.
    pub text: String,
    // SHA-256 of the bytes on disk.
    pub version: String,
    // Both are for a note that is deleted on disk while it is edited: a merge writes it again
    // with them.
    pub line_end: LineEnd,
    pub bom: bool,
    // Why the file cannot be edited.
    pub read_only: Option<String>,
    #[ts(type = "number")]
    pub modified_ms: u64,
}
