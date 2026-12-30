use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use common::structs::{ArtifactItem, EntryKind, RepoPath};
use rayon::prelude::*;
use walkdir::{DirEntry, WalkDir};

use super::PageTitle;
use crate::services::files::{Stamp, TextFile, TreeBuilder};

// Finds the artifacts of a repo.
pub struct ArtifactListing;

impl ArtifactListing {
    // How far into a file the title is looked for.
    const HEAD: u64 = 64 * 1024;

    // The one dot folder that is looked into: the pictures that notes attach are there.
    const ATTACHMENTS: &str = ".attachments";

    // Every page, picture, PDF file and text file that is not ignored, by path. Of the dot folders only the
    // attachments count, and only their pictures. No item has a preview yet. It reads the disk:
    // call it on a blocking thread.
    pub fn of(root: &Path) -> Result<Vec<ArtifactItem>, anyhow::Error> {
        let mut items: Vec<ArtifactItem> = Self::files(root)?
            .into_par_iter()
            .filter_map(|(path, kind, file)| Self::item(path, kind, &file))
            .collect();
        items.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(items)
    }

    // A link is not followed, so no file is listed twice and none outside the repo.
    pub(crate) fn files(root: &Path) -> Result<Vec<(RepoPath, EntryKind, PathBuf)>, anyhow::Error> {
        if !root.is_dir() {
            anyhow::bail!("the notebook folder is not there");
        }
        let git = git2::Repository::open(root).ok();
        let entries = WalkDir::new(root)
            .into_iter()
            .filter_entry(|entry| Self::shown(root, git.as_ref(), entry));
        Ok(entries
            // A folder that cannot be read hides only what it holds.
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_file())
            .filter_map(|entry| {
                let name = entry.file_name().to_string_lossy();
                let kind = TreeBuilder::kind_of(&name, entry.path());
                let path = Self::relative(root, entry.path())?;
                Self::listed(&path, kind).then(|| (path, kind, entry.into_path()))
            })
            .collect())
    }

    // Folders are checked too, so nothing below an ignored folder is read.
    fn shown(root: &Path, git: Option<&git2::Repository>, entry: &DirEntry) -> bool {
        if entry.depth() == 0 {
            return true;
        }
        let name = entry.file_name().to_string_lossy();
        let folder = entry.file_type().is_dir();
        if name.starts_with('.') && !(folder && name == Self::ATTACHMENTS) {
            return false;
        }
        if !folder && !Self::can_be_listed(&name) {
            return false;
        }
        let Some((git, path)) = git.zip(Self::relative(root, entry.path())) else {
            return true;
        };
        // The slash tells git that a rule for folders applies.
        let asked = if folder {
            format!("{}/", path.as_str())
        } else {
            path.to_string()
        };
        !git.is_path_ignored(Path::new(&asked)).unwrap_or(false)
    }

    // A name that does not tell can be that of a text file.
    fn can_be_listed(name: &str) -> bool {
        Self::is_artifact(TreeBuilder::kind(name)) || TextFile::by_name(name).is_none()
    }

    fn is_artifact(kind: EntryKind) -> bool {
        matches!(
            kind,
            EntryKind::Artifact | EntryKind::Image | EntryKind::Pdf | EntryKind::Text
        )
    }

    fn listed(path: &RepoPath, kind: EntryKind) -> bool {
        let attached = path
            .as_str()
            .split('/')
            .any(|part| part == Self::ATTACHMENTS);
        Self::is_artifact(kind) && (!attached || kind == EntryKind::Image)
    }

    fn relative(root: &Path, file: &Path) -> Option<RepoPath> {
        let relative = file.strip_prefix(root).ok()?;
        let parts: Option<Vec<&str>> = relative.iter().map(|part| part.to_str()).collect();
        RepoPath::new(&parts?.join("/")).ok()
    }

    fn item(path: RepoPath, kind: EntryKind, file: &Path) -> Option<ArtifactItem> {
        let opened = File::open(file).ok()?;
        let modified_ms = Stamp::millis(&opened.metadata().ok()?);
        // Only a page has a title, so no other file is read.
        let title = if kind == EntryKind::Artifact {
            let mut start = Vec::new();
            opened.take(Self::HEAD).read_to_end(&mut start).ok()?;
            PageTitle::of(&start)
        } else {
            None
        };
        let name = title.unwrap_or_else(|| path.file_name().to_string());
        Some(ArtifactItem {
            path: path.to_string(),
            name,
            kind,
            modified_ms,
            preview: None,
            waits: false,
        })
    }
}
