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
        // A rewritten note that moves is planned at its new path.
        let moved: Vec<&str> = std::iter::once(&self.to)
            .chain(self.attachments.iter().map(|step| &step.to))
            .map(|path| path.as_str())
            .collect();
        let moves = |path: &str| {
            moved.iter().any(|to| {
                path.strip_prefix(to)
                    .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
            })
        };
        RenamePreview {
            from: self.from.to_string(),
            to: self.to.to_string(),
            notes: self.notes.len() as u32,
            links: self.notes.iter().map(|note| note.edits.len() as u32).sum(),
            others: self
                .notes
                .iter()
                .map(|note| note.path.to_string())
                .filter(|path| !moves(path))
                .collect(),
            unread: self.unread.clone(),
        }
    }
}
