use super::ParsedLink;

// A link with its own text, so that it can be used without the text of its note. The spans of
// `link` are places in `raw`.
#[derive(Debug, Clone)]
pub struct StoredLink {
    pub raw: String,
    pub link: ParsedLink,
}

impl StoredLink {
    // `text` is the text of the note.
    pub fn new(text: &str, mut link: ParsedLink) -> Self {
        let raw = text[link.span.clone()].to_string();
        let start = link.span.start;
        link.target_span = link.target_span.start - start..link.target_span.end - start;
        link.span = 0..raw.len();
        Self { raw, link }
    }
}
