use std::collections::BTreeSet;
use std::ops::Range;

use super::{FileSet, LinkForm, LinkResolver, NoteParser, ParsedLink};

// The links of a note that lead to a file. What they name is known, so their words must not count
// as the name of some other file.
pub struct OtherLinks<'a, 'f> {
    resolver: &'a LinkResolver<'f>,
}

impl<'a, 'f> OtherLinks<'a, 'f> {
    pub fn new(resolver: &'a LinkResolver<'f>) -> Self {
        Self { resolver }
    }

    // The text of the note `from` with spaces in place of each address that leads to a file, and
    // of a label that is only the name of that file. Every other byte stays, and so does a link
    // that can lead to a file of `asked`.
    pub fn blank(&self, from: &str, text: &str, asked: &BTreeSet<String>) -> String {
        let mut out = text.as_bytes().to_vec();
        for link in NoteParser::parse(text) {
            let found = self.resolver.resolve(from, &link);
            if found
                .path
                .iter()
                .chain(&found.choices)
                .any(|path| asked.contains(path))
            {
                continue;
            }
            let Some(path) = found.path else {
                continue;
            };
            let label =
                Self::label(text, &link).filter(|label| Self::is_name(&text[label.clone()], &path));
            for range in label.into_iter().chain([link.target_span]) {
                out[range].fill(b' ');
            }
        }
        // Each range starts and ends between two characters, so the bytes are still text.
        String::from_utf8_lossy(&out).into_owned()
    }

    fn label(text: &str, link: &ParsedLink) -> Option<Range<usize>> {
        if link.form != LinkForm::Markdown {
            return None;
        }
        let start = link.span.start + 1;
        let end = start + text[start..link.target_span.start].rfind("](")?;
        Some(start..end)
    }

    // Also the name that the file had before it got a number.
    fn is_name(label: &str, path: &str) -> bool {
        let name = FileSet::loose(FileSet::name_of(path));
        let label = FileSet::loose(label);
        let (stem, ending) = name.rsplit_once('.').unwrap_or((&name, ""));
        let unnumbered = stem
            .rsplit_once(' ')
            .filter(|(_, number)| number.parse::<u32>().is_ok())
            .map(|(stem, _)| format!("{stem}.{ending}"));
        label == name || Some(label) == unnumbered
    }
}
