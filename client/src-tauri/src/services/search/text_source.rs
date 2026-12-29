use std::borrow::Cow;
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

use super::PageText;
use crate::services::files::{FileRetry, SourceText};

// Where the text of one file comes from, once the index is free.
pub enum TextSource {
    Note(PathBuf),
    // The text of a page as the search backend keeps it, or else its file.
    Page { file: PathBuf, kept: Option<String> },
}

impl TextSource {
    // None for a file that holds no text that can be read. `reads` counts the files that are read.
    pub fn text(&self, reads: &AtomicU64) -> io::Result<Option<Cow<'_, str>>> {
        match self {
            Self::Page {
                kept: Some(text), ..
            } => Ok(Some(Cow::Borrowed(text))),
            Self::Page { file, kept: None } => {
                let text = PageText::read(file)?;
                if text.is_some() {
                    reads.fetch_add(1, Ordering::Relaxed);
                }
                Ok(text.map(Cow::Owned))
            }
            Self::Note(file) => {
                reads.fetch_add(1, Ordering::Relaxed);
                let bytes = FileRetry::read(file)?;
                Ok(SourceText::decode(&bytes).map(|source| Cow::Owned(source.text())))
            }
        }
    }
}
