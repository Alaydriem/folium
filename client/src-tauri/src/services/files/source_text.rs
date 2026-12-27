use common::structs::{LineEnd, TextEdit};
use sha2::{Digest, Sha256};

use super::TextCursor;

// The text of a file as it is on disk: its byte order mark and each of its line ends.
pub struct SourceText(String);

impl SourceText {
    const BOM: &'static str = "\u{feff}";

    // None for bytes that are not UTF-8.
    pub fn decode(bytes: &[u8]) -> Option<Self> {
        String::from_utf8(bytes.to_vec()).ok().map(Self)
    }

    // SHA-256 of the bytes on disk.
    pub fn version_of(bytes: &[u8]) -> String {
        format!("{:x}", Sha256::digest(bytes))
    }

    // LF line ends only.
    pub fn normalize(text: &str) -> String {
        text.replace("\r\n", "\n").replace('\r', "\n")
    }

    // The first one, or LF for a text with none.
    pub fn line_end(&self) -> LineEnd {
        match TextCursor::first_break(self.body()) {
            Some("\r\n") => LineEnd::CrLf,
            Some("\r") => LineEnd::Cr,
            _ => LineEnd::Lf,
        }
    }

    pub fn has_bom(&self) -> bool {
        self.0.starts_with(Self::BOM)
    }

    // The bytes of a new file for an LF text.
    pub fn encode(text: &str, line_end: LineEnd, bom: bool) -> Vec<u8> {
        let end = match line_end {
            LineEnd::Lf => "\n",
            LineEnd::CrLf => "\r\n",
            LineEnd::Cr => "\r",
        };
        let mark = if bom { Self::BOM } else { "" };
        format!("{mark}{}", text.replace('\n', end)).into_bytes()
    }

    // The text that the editor works on.
    pub fn text(&self) -> String {
        Self::normalize(self.body())
    }

    // The new bytes of the file. They are built from slices of the old text and the inserted text,
    // so no byte outside the edits can change.
    pub fn apply(&self, edits: &[TextEdit]) -> Result<Vec<u8>, anyhow::Error> {
        let body = self.body();
        let mark = self.0.len() - body.len();
        let mut out = self.0.as_bytes()[..mark].to_vec();
        let mut cursor = TextCursor::new(body);
        let mut kept_from = 0;
        let mut last_to = 0;

        for edit in edits {
            if edit.from > edit.to || edit.from < last_to {
                anyhow::bail!("the edits overlap or are not in order");
            }
            last_to = edit.to;

            let from = cursor.advance(edit.from)?;
            let before = cursor.last_break();
            let to = cursor.advance(edit.to)?;
            // At the end of a line, a new break is like the one there. Elsewhere it is like the
            // break of the line before.
            let end = TextCursor::break_at(body, to)
                .or(before)
                .or_else(|| TextCursor::first_break(body))
                .unwrap_or("\n");
            let insert = Self::normalize(&edit.insert).replace('\n', end);

            Self::append(&mut out, &body.as_bytes()[kept_from..from]);
            Self::append(&mut out, insert.as_bytes());
            kept_from = to;
        }
        Self::append(&mut out, &body.as_bytes()[kept_from..]);
        Ok(out)
    }

    fn body(&self) -> &str {
        self.0.strip_prefix(Self::BOM).unwrap_or(&self.0)
    }

    // A lone CR and a LF that an edit brings together would be read as one line end. One more LF
    // keeps both lines.
    fn append(out: &mut Vec<u8>, piece: &[u8]) {
        if out.last() == Some(&b'\r') && piece.first() == Some(&b'\n') {
            out.push(b'\n');
        }
        out.extend_from_slice(piece);
    }
}
