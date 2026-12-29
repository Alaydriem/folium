use std::collections::BTreeSet;
use std::io;
use std::path::{Path, PathBuf};

use tauri_plugin_curia::curia;

use super::{Fts5Backend, PlainBackend, SearchBackend, SearchText};
use crate::services::index_store::NoteStamp;

// The backend that is in use. A new one needs a variant here and nothing else outside this module.
pub enum SearchBackendType {
    Fts5(Fts5Backend),
    Plain(PlainBackend),
}

impl SearchBackendType {
    // Falls back to `Plain` when the database cannot be opened or made again.
    pub fn open(file: &Path, root: &Path) -> Self {
        Self::or_plain(Fts5Backend::open(file, root))
    }

    // Kept until it is dropped.
    pub fn temporary() -> Self {
        Self::or_plain(Fts5Backend::temporary())
    }

    // The database of the search that stands beside the index file `index`.
    pub fn file_beside(index: &Path) -> PathBuf {
        index.with_extension(Fts5Backend::EXTENSION)
    }

    // Whether the entry of the index folder, a file or a folder, belongs to the search.
    pub fn owns(entry: &Path) -> bool {
        Fts5Backend::owns(entry)
    }

    pub fn delete(file: &Path) -> io::Result<()> {
        Fts5Backend::delete(file)
    }

    fn or_plain(opened: Result<Fts5Backend, anyhow::Error>) -> Self {
        match opened {
            Ok(backend) => Self::Fts5(backend),
            Err(e) => {
                curia::warn!("the search works without its database", { "error": e.to_string() });
                Self::Plain(PlainBackend::new())
            }
        }
    }
}

impl SearchBackend for SearchBackendType {
    fn put(&self, texts: &[SearchText]) -> Result<(), anyhow::Error> {
        match self {
            Self::Fts5(backend) => backend.put(texts),
            Self::Plain(backend) => backend.put(texts),
        }
    }

    fn forget(&self, paths: &[String]) -> Result<(), anyhow::Error> {
        match self {
            Self::Fts5(backend) => backend.forget(paths),
            Self::Plain(backend) => backend.forget(paths),
        }
    }

    fn waiting(&self, files: &[(String, NoteStamp)]) -> Result<Vec<String>, anyhow::Error> {
        match self {
            Self::Fts5(backend) => backend.waiting(files),
            Self::Plain(backend) => backend.waiting(files),
        }
    }

    fn can_hold(&self, word: &str) -> Result<BTreeSet<String>, anyhow::Error> {
        match self {
            Self::Fts5(backend) => backend.can_hold(word),
            Self::Plain(backend) => backend.can_hold(word),
        }
    }

    fn paths(&self) -> Result<BTreeSet<String>, anyhow::Error> {
        match self {
            Self::Fts5(backend) => backend.paths(),
            Self::Plain(backend) => backend.paths(),
        }
    }

    fn page(&self, path: &str) -> Result<Option<String>, anyhow::Error> {
        match self {
            Self::Fts5(backend) => backend.page(path),
            Self::Plain(backend) => backend.page(path),
        }
    }
}
