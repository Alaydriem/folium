use std::fs;
use std::path::PathBuf;

use rayon::prelude::*;

use super::FileSet;
use crate::services::files::SourceText;
use crate::services::index_store::NoteStamp;
use crate::services::search::PageText;
use crate::services::search::backend::SearchText;

// A part of the text that waits for the search backend. Its files are read and scanned with no
// lock held, and it is taken in only when nothing changed meanwhile.
pub struct TextStep {
    root: PathBuf,
    // The count of changes when the files were chosen.
    revision: u64,
    files: Vec<(String, NoteStamp)>,
    // For each file that was read, its text, or None when it cannot be read.
    read: Vec<(String, Option<SearchText>)>,
}

impl TextStep {
    pub fn new(root: PathBuf, revision: u64, files: Vec<(String, NoteStamp)>) -> Self {
        Self {
            root,
            revision,
            files,
            read: Vec::new(),
        }
    }

    // Gives how many files were read.
    pub fn read(&mut self) -> u64 {
        self.read = self
            .files
            .par_iter()
            .map(|(path, stamp)| (path.clone(), self.text(path, *stamp)))
            .collect();
        self.files
            .iter()
            .filter(|(path, stamp)| !Self::is_name_only(path, *stamp))
            .count() as u64
    }

    pub fn revision(&self) -> u64 {
        self.revision
    }

    pub fn files(&self) -> &[(String, NoteStamp)] {
        &self.files
    }

    pub fn into_read(self) -> Vec<(String, Option<SearchText>)> {
        self.read
    }

    fn is_name_only(path: &str, stamp: NoteStamp) -> bool {
        FileSet::is_page(path) && stamp.size > PageText::LARGEST
    }

    fn text(&self, path: &str, stamp: NoteStamp) -> Option<SearchText> {
        let mut text = SearchText {
            path: path.to_string(),
            stamp,
            folded: None,
            page: None,
        };
        if Self::is_name_only(path, stamp) {
            return Some(text);
        }
        let bytes = fs::read(self.root.join(path)).ok()?;
        if FileSet::is_page(path) {
            let page = PageText::of_bytes(&bytes);
            text.take(&page);
            text.page = Some(page);
        } else {
            text.take(&SourceText::decode(&bytes)?.text());
        }
        Some(text)
    }
}
