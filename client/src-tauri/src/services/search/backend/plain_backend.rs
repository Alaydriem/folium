use std::collections::{BTreeMap, BTreeSet};

use parking_lot::Mutex;

use super::{SearchBackend, SearchText};
use crate::services::index_store::NoteStamp;

// No index at all: every file can hold every word. It needs no database, so the search answers
// when none can be opened. It keeps no text in memory: whoever wants that of a page reads the file.
#[derive(Default)]
pub struct PlainBackend {
    files: Mutex<BTreeMap<String, NoteStamp>>,
}

impl PlainBackend {
    pub fn new() -> Self {
        Self::default()
    }
}

impl SearchBackend for PlainBackend {
    fn put(&self, texts: &[SearchText]) -> Result<(), anyhow::Error> {
        let mut files = self.files.lock();
        for text in texts {
            files.insert(text.path.clone(), text.stamp);
        }
        Ok(())
    }

    fn forget(&self, paths: &[String]) -> Result<(), anyhow::Error> {
        let mut files = self.files.lock();
        for path in paths {
            files.remove(path);
        }
        Ok(())
    }

    fn waiting(&self, files: &[(String, NoteStamp)]) -> Result<Vec<String>, anyhow::Error> {
        let known = self.files.lock();
        Ok(files
            .iter()
            .filter(|(path, stamp)| known.get(path) != Some(stamp))
            .map(|(path, _)| path.clone())
            .collect())
    }

    fn can_hold(&self, _word: &str) -> Result<BTreeSet<String>, anyhow::Error> {
        Ok(self.files.lock().keys().cloned().collect())
    }

    fn paths(&self) -> Result<BTreeSet<String>, anyhow::Error> {
        Ok(self.files.lock().keys().cloned().collect())
    }

    fn page(&self, _path: &str) -> Result<Option<String>, anyhow::Error> {
        Ok(None)
    }
}
