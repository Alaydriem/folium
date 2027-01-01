use std::fs;
use std::path::Path;

use common::response::LinkPlace;
use common::structs::{EntryKind, RepoPath};

use super::FileSet;
use crate::services::artifacts::ArtifactKind;
use crate::services::files::{NoteFolder, PathGuard, Stamp, TreeBuilder};

// Finds the file or folder that a path from a link names on the disk.
pub struct DiskPlace;

impl DiskPlace {
    // The folders of git and of Folium itself. No picture comes from them.
    const CLOSED: [&'static str; 2] = [".git", ".folium"];

    pub fn is_closed(folder: &str) -> bool {
        Self::CLOSED
            .iter()
            .any(|name| folder.eq_ignore_ascii_case(name))
    }

    // A picture can also be in a hidden folder, when a note names its whole path. None for any
    // other file.
    pub fn picture(path: &str) -> Option<RepoPath> {
        let path = RepoPath::new(path).ok()?;
        let kind = ArtifactKind::of(path.file_name());
        let open = !path.as_str().split('/').any(Self::is_closed);
        (open && matches!(kind, Some((ArtifactKind::Image, _)))).then_some(path)
    }

    // None for a path that leaves its folder or names something hidden. The attachments of a
    // note are in a hidden folder and can be shown.
    pub fn allowed(path: &str) -> Option<RepoPath> {
        let path = RepoPath::new(path).ok()?;
        let mut parts = path.as_str().split('/').peekable();
        while let Some(part) = parts.next() {
            let attachments =
                parts.peek().is_some() && part.eq_ignore_ascii_case(NoteFolder::ATTACHMENTS);
            if part.starts_with('.') && !attachments {
                return None;
            }
        }
        Some(path)
    }

    // With the names as the disk spells them. Reads the disk: call it on a blocking thread.
    pub fn find(repo_id: &str, guard: &PathGuard, path: &RepoPath) -> Option<LinkPlace> {
        let mut at = guard.root().to_path_buf();
        let mut names = Vec::new();
        for part in path.as_str().split('/') {
            // A link to a folder is not followed, as in the file tree.
            if !names.is_empty() && !fs::symlink_metadata(&at).is_ok_and(|found| found.is_dir()) {
                return None;
            }
            let name = Self::spelled(&at, part)?;
            at.push(&name);
            names.push(name);
        }
        let real = RepoPath::new(&names.join("/")).ok()?;
        let file = guard.target(&real).ok()?;
        let metadata = fs::metadata(&file).ok()?;
        let kind = if !metadata.is_dir() {
            TreeBuilder::kind_of(real.file_name(), &file)
        } else if fs::symlink_metadata(&at).is_ok_and(|found| found.is_dir()) {
            EntryKind::Folder
        } else {
            return None;
        };
        Some(LinkPlace {
            repo_id: repo_id.to_string(),
            path: real.to_string(),
            kind,
            modified_ms: Stamp::millis(&metadata),
        })
    }

    // The name in the folder that `part` means, as the disk spells it. The same letters come
    // before another form of an accent, and that before another case. The folder is listed, so
    // that a short name of Windows names nothing.
    fn spelled(folder: &Path, part: &str) -> Option<String> {
        let exact = FileSet::exact(part);
        let loose = FileSet::loose(part);
        fs::read_dir(folder)
            .ok()?
            .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
            .filter_map(|name| {
                let rank = if name == part {
                    0
                } else if FileSet::exact(&name) == exact {
                    1
                } else if FileSet::loose(&name) == loose {
                    2
                } else {
                    return None;
                };
                Some((rank, name))
            })
            .min()
            .map(|(_, name)| name)
    }
}
