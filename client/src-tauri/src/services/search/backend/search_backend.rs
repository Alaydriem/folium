use std::collections::BTreeSet;

use super::SearchText;
use crate::services::index_store::NoteStamp;

// Keeps the search text of one notebook and says which files can hold a word. It does not rank,
// count or check: the search does that by reading the files, so every backend gives the same
// results.
pub trait SearchBackend {
    fn put(&self, texts: &[SearchText]) -> Result<(), anyhow::Error>;

    fn forget(&self, paths: &[String]) -> Result<(), anyhow::Error>;

    // The files that the backend does not have with this stamp, in the order they were given.
    fn waiting(&self, files: &[(String, NoteStamp)]) -> Result<Vec<String>, anyhow::Error>;

    // `word` is folded. May name too many of the files that the backend has, never too few.
    fn can_hold(&self, word: &str) -> Result<BTreeSet<String>, anyhow::Error>;

    // Every file that the backend has.
    fn paths(&self) -> Result<BTreeSet<String>, anyhow::Error>;

    // None when the backend does not keep it: the file is then to be read.
    fn page(&self, path: &str) -> Result<Option<String>, anyhow::Error>;
}
