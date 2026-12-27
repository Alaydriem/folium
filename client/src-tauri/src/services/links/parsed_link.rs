use std::ops::Range;

use super::LinkForm;

// One link as a note holds it, before it is known which file it goes to.
#[derive(Debug, Clone)]
pub struct ParsedLink {
    pub form: LinkForm,
    // The whole link, in bytes of the LF text.
    pub span: Range<usize>,
    // The part of the span that names the file, as written: no heading, no other text.
    pub target_span: Range<usize>,
    // The file that is named. A Markdown address is decoded.
    pub target: String,
    pub heading: Option<String>,
    // A Markdown address between `<` and `>`, which may hold spaces.
    pub angled: bool,
    // UTF-16 offsets of the span.
    pub start: u32,
    pub end: u32,
    pub sentence: String,
}
