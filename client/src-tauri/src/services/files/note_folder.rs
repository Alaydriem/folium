use std::collections::HashSet;
use std::fs;
use std::path::Path;

use common::structs::RepoPath;
use walkdir::WalkDir;

use super::{EntryMove, EntryMover, FreeName};
use crate::services::links::FileSet;

// The folder that holds the attachments of one note: `.attachments/<file name of the note>`,
// beside the note.
pub struct NoteFolder;

impl NoteFolder {
    pub const ATTACHMENTS: &'static str = ".attachments";

    pub fn of(note: &RepoPath) -> Result<RepoPath, anyhow::Error> {
        let folder = match note.parent() {
            Some(parent) => parent.join(Self::ATTACHMENTS)?,
            None => RepoPath::new(Self::ATTACHMENTS)?,
        };
        Ok(folder.join(note.file_name())?)
    }

    // The note folder that a file is in, when it is in one.
    pub fn holding(path: &RepoPath) -> Option<RepoPath> {
        let mut folder = path.parent();
        while let Some(found) = folder {
            let parent = found.parent();
            if FileSet::is_note(found.file_name())
                && parent
                    .as_ref()
                    .is_some_and(|parent| parent.file_name() == Self::ATTACHMENTS)
            {
                return Some(found);
            }
            folder = parent;
        }
        None
    }

    // What has to move so that the attachments follow a note. It is the folder as a whole, or,
    // when another folder is at the target, each file to a name that is free there.
    pub fn moves(
        root: &Path,
        from: &RepoPath,
        to: &RepoPath,
    ) -> Result<Vec<EntryMove>, anyhow::Error> {
        let is_note = FileSet::is_note(from.as_str())
            && FileSet::is_note(to.as_str())
            && from.to_path(root).is_file();
        if !is_note {
            return Ok(Vec::new());
        }
        let (old, new) = (Self::of(from)?, Self::of(to)?);
        let (source, target) = (old.to_path(root), new.to_path(root));
        if !source.symlink_metadata().is_ok_and(|found| found.is_dir()) {
            return Ok(Vec::new());
        }
        if target.symlink_metadata().is_err() || EntryMover::same_entry(&source, &target) {
            return Ok(vec![EntryMove { from: old, to: new }]);
        }

        let mut moves = Vec::new();
        let mut taken = HashSet::new();
        for file in Self::files(root, &old) {
            let inside = &file.as_str()[old.as_str().len() + 1..];
            let wanted = new.join(inside)?;
            let folder = wanted.parent().unwrap_or_else(|| new.clone());
            let free = Self::free(root, &folder, wanted.file_name(), &mut taken)?;
            moves.push(EntryMove {
                from: file,
                to: free,
            });
        }
        Ok(moves)
    }

    // The first name like `name` in `folder` that no entry has and that is not in `taken`.
    pub fn free(
        root: &Path,
        folder: &RepoPath,
        name: &str,
        taken: &mut HashSet<String>,
    ) -> Result<RepoPath, anyhow::Error> {
        for candidate in FreeName::file(name).candidates() {
            let path = folder.join(&candidate)?;
            if path.to_path(root).symlink_metadata().is_err()
                && taken.insert(FileSet::loose(path.as_str()))
            {
                return Ok(path);
            }
        }
        anyhow::bail!("there is no free name")
    }

    // Every file below `folder`, by path.
    pub fn files(root: &Path, folder: &RepoPath) -> Vec<RepoPath> {
        WalkDir::new(folder.to_path(root))
            .sort_by_file_name()
            .into_iter()
            .filter_map(Result::ok)
            .filter(|entry| !entry.file_type().is_dir())
            .filter_map(|entry| {
                let relative = entry.path().strip_prefix(root).ok()?;
                RepoPath::new(&relative.to_str()?.replace('\\', "/")).ok()
            })
            .collect()
    }

    // Removes the folders of `folder` that hold nothing, and then its `.attachments`. A folder
    // that holds a file stays, also one that another program wrote just now.
    pub fn prune(root: &Path, folder: &RepoPath) {
        for entry in WalkDir::new(folder.to_path(root))
            .contents_first(true)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_dir())
        {
            let _ = fs::remove_dir(entry.path());
        }
        if let Some(parent) = folder.parent()
            && parent.file_name() == Self::ATTACHMENTS
        {
            let _ = fs::remove_dir(parent.to_path(root));
        }
    }
}
