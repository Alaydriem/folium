use std::fs;
use std::path::Path;

use common::structs::{RepoPath, TextEdit};

use super::{FileSet, LinkAddress, LinkForm, LinkResolver, LinkWriter, NoteParser, ParsedLink};
use crate::services::files::{AtomicFile, SourceText};

// The links of a note that comes back from the trash, when files of its attachments folder came
// back to other places than the note names.
pub struct RestoredLinks<'a> {
    root: &'a Path,
    // Where the note was when it was deleted.
    note: &'a RepoPath,
    // Each file by the path it had and the path it has now.
    moved: &'a [(String, String)],
}

impl<'a> RestoredLinks<'a> {
    pub fn new(root: &'a Path, note: &'a RepoPath, moved: &'a [(String, String)]) -> Self {
        Self { root, note, moved }
    }

    // Writes the new addresses into the note that is in `file`. No other byte changes, and a file
    // that is not text stays as it is.
    pub fn write(&self, file: &Path) -> Result<(), anyhow::Error> {
        if self.moved.iter().all(|(old, new)| old == new) {
            return Ok(());
        }
        let Some(source) = SourceText::decode(&fs::read(file)?) else {
            return Ok(());
        };
        let text = source.text();
        let mut edits: Vec<TextEdit> = NoteParser::parse(&text)
            .iter()
            .filter_map(|link| {
                let insert = self.target(link, &text[link.target_span.clone()])?;
                let before = &text[link.span.start..link.target_span.start];
                let from = link.start + before.encode_utf16().count() as u32;
                let written = &text[link.target_span.clone()];
                let to = from + written.encode_utf16().count() as u32;
                Some(TextEdit { from, to, insert })
            })
            .collect();
        // A link around a picture starts first, but its address comes after the one inside.
        edits.sort_by_key(|edit| edit.from);
        if edits.is_empty() {
            return Ok(());
        }
        AtomicFile::write(file, &source.apply(&edits)?)
    }

    // The new text for the target of a link, when the link names a file that is now elsewhere.
    fn target(&self, link: &ParsedLink, written: &str) -> Option<String> {
        let insert = match link.form {
            LinkForm::Markdown => self.markdown(link)?,
            LinkForm::Wiki => self.wiki(&link.target)?,
        };
        (insert != written).then_some(insert)
    }

    fn markdown(&self, link: &ParsedLink) -> Option<String> {
        let folder = FileSet::folder_of(self.note.as_str());
        let near = LinkResolver::join(folder, &link.target)?;
        if let Some(new) = self.new_path(&near) {
            let mut address = LinkAddress::relative(folder, new);
            if link.target.starts_with("./") {
                address = format!("./{address}");
            }
            return Some(LinkAddress::encode(&address, link.angled));
        }
        // An address from the top of the repo, when no file is beside the note at that address.
        if link.target.starts_with("./") || link.target.starts_with("../") || self.is_file(&near) {
            return None;
        }
        let root = LinkResolver::join("", &link.target)?;
        Some(LinkAddress::encode(self.new_path(&root)?, link.angled))
    }

    // A `[[target]]` names the end of a path, so the same number of parts of the new one.
    fn wiki(&self, target: &str) -> Option<String> {
        let slash = if target.starts_with('/') { "/" } else { "" };
        let named = FileSet::loose(target.trim_start_matches('/'));
        let (_, new) = self.moved.iter().find(|(old, _)| {
            let old = FileSet::loose(old);
            old == named || old.ends_with(&format!("/{named}"))
        })?;
        // A file at exactly this path is the one that the link names.
        let whole = self.new_path(target).is_none() && self.is_file(target);
        if whole {
            return None;
        }
        let parts: Vec<&str> = new.split('/').collect();
        let count = named.split('/').count().min(parts.len());
        let insert = format!("{slash}{}", parts[parts.len() - count..].join("/"));
        LinkWriter::holds(&insert).then_some(insert)
    }

    fn new_path(&self, path: &str) -> Option<&str> {
        let wanted = FileSet::loose(path);
        self.moved
            .iter()
            .find(|(old, _)| FileSet::loose(old) == wanted)
            .map(|(_, new)| new.as_str())
    }

    fn is_file(&self, path: &str) -> bool {
        RepoPath::new(path).is_ok_and(|path| path.to_path(self.root).is_file())
    }
}
