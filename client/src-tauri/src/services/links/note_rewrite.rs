use common::structs::{RepoPath, TextEdit};
use serde::{Deserialize, Serialize};

// The new link texts of one note.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteRewrite {
    // Where the note is after the move.
    pub path: RepoPath,
    // The version of the note that the edits are for.
    pub version: String,
    pub edits: Vec<TextEdit>,
    pub read_only: Option<String>,
}
