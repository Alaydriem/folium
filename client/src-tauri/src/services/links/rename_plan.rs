use common::structs::{RenamePreview, RepoPath, UnreadNote};
use serde::{Deserialize, Serialize};

use super::NoteRewrite;
use crate::services::files::EntryMove;

// Everything a rename will do, before it does any of it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RenamePlan {
    pub repo_id: String,
    pub from: RepoPath,
    pub to: RepoPath,
    // The attachments of a note, which go with it.
    #[serde(default)]
    pub attachments: Vec<EntryMove>,
    pub notes: Vec<NoteRewrite>,
    pub unread: Vec<UnreadNote>,
}

impl RenamePlan {
    pub fn preview(&self) -> RenamePreview {
        RenamePreview {
            from: self.from.to_string(),
            to: self.to.to_string(),
            notes: self.notes.len() as u32,
            links: self.notes.iter().map(|note| note.edits.len() as u32).sum(),
            unread: self.unread.clone(),
        }
    }
}
