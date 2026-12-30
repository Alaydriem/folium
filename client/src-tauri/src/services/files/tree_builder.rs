use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::Path;

use common::structs::{EntryKind, RepoPath, TreeEntry};
use rayon::prelude::*;
use tauri_plugin_curia::curia;

use super::{PathGuard, Stamp, TextFile};

// The rows of the file tree: in each folder the folders first, then the files, by name. A name that
// starts with a dot is hidden, and a link is never followed into a folder.
pub struct TreeBuilder {
    guard: PathGuard,
    rows: Vec<TreeEntry>,
}

impl TreeBuilder {
    pub fn new(guard: PathGuard) -> Self {
        Self {
            guard,
            rows: Vec::new(),
        }
    }

    pub fn build(mut self) -> Result<Vec<TreeEntry>, anyhow::Error> {
        self.add_folder(None)?;
        self.mark_ignored();
        Ok(self.rows)
    }

    // The notes of the tree, found by their names alone: no file is opened.
    // A folder that is not there, is hidden or is a link holds none.
    pub fn count_notes(self, folder: Option<&RepoPath>) -> Result<u32, anyhow::Error> {
        let Some(folder) = folder else {
            return self.count_folder(self.guard.root());
        };
        if folder.as_str().split('/').any(|name| name.starts_with('.')) {
            return Ok(0);
        }
        let mut at = self.guard.root().to_path_buf();
        for name in folder.as_str().split('/') {
            at.push(name);
            if !fs::symlink_metadata(&at).is_ok_and(|found| found.is_dir()) {
                return Ok(0);
            }
        }
        self.count_folder(&at)
    }

    fn count_folder(&self, folder: &Path) -> Result<u32, anyhow::Error> {
        let mut notes = 0;
        for entry in fs::read_dir(folder)? {
            let Ok(entry) = entry else { continue };
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name.starts_with('.') {
                continue;
            }
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_dir() {
                // A folder that cannot be read shows as empty in the tree.
                notes += self.count_folder(&entry.path()).unwrap_or(0);
            } else if Self::kind(&name) == EntryKind::Note && RepoPath::new(&name).is_ok() {
                // A link counts when it leads to a file of the repo.
                let is_file = !file_type.is_symlink()
                    || self
                        .guard
                        .inside(&entry.path())
                        .is_ok_and(|real| real.is_file());
                notes += u32::from(is_file);
            }
        }
        Ok(notes)
    }

    // Gives the count of notes in the folder and below it.
    fn add_folder(&mut self, folder: Option<&RepoPath>) -> Result<u32, anyhow::Error> {
        let disk = match folder {
            Some(folder) => folder.to_path(self.guard.root()),
            None => self.guard.root().to_path_buf(),
        };
        let listed = match fs::read_dir(disk) {
            Ok(listed) => listed,
            // Only the repo folder itself must be readable. Another one shows as empty.
            Err(e) if folder.is_some() => {
                Self::skipped(folder.map_or("", RepoPath::as_str), &e);
                return Ok(0);
            }
            Err(e) => return Err(e.into()),
        };
        let mut entries = Vec::new();
        for entry in listed {
            let entry = match entry {
                Ok(entry) => entry,
                Err(e) => {
                    Self::skipped(folder.map_or("", RepoPath::as_str), &e);
                    continue;
                }
            };
            let Ok(name) = entry.file_name().into_string() else {
                Self::skipped(
                    &entry.file_name().to_string_lossy(),
                    &io::ErrorKind::InvalidData.into(),
                );
                continue;
            };
            if name.starts_with('.') {
                continue;
            }
            // An entry that went away since the folder was listed is left out.
            let metadata = entry.file_type().and_then(|file_type| {
                if !file_type.is_symlink() {
                    return entry.metadata().map(Some);
                }
                match self.guard.inside(&entry.path()) {
                    Ok(real) if real.is_file() => fs::metadata(real).map(Some),
                    _ => Ok(None),
                }
            });
            match metadata {
                Ok(Some(metadata)) => {
                    entries.push((!metadata.is_dir(), name.to_lowercase(), name, metadata));
                }
                Ok(None) => {}
                Err(e) => Self::skipped(&name, &e),
            }
        }
        entries.sort_by(|a, b| (a.0, &a.1, &a.2).cmp(&(b.0, &b.1, &b.2)));

        let mut notes = 0;
        for (is_file, _, name, metadata) in entries {
            let path = match folder {
                Some(folder) => folder.join(&name),
                None => RepoPath::new(&name),
            };
            let Ok(path) = path else {
                Self::skipped(&name, &io::ErrorKind::InvalidInput.into());
                continue;
            };
            let kind = if is_file {
                Self::kind_of(&name, &path.to_path(self.guard.root()))
            } else {
                EntryKind::Folder
            };
            let row = self.rows.len();
            self.rows.push(TreeEntry {
                path: path.to_string(),
                name,
                kind,
                modified_ms: Stamp::millis(&metadata),
                note_count: 0,
                ignored: false,
            });
            if kind == EntryKind::Folder {
                let below = self.add_folder(Some(&path))?;
                self.rows[row].note_count = below;
                notes += below;
            } else if kind == EntryKind::Note {
                notes += 1;
            }
        }
        Ok(notes)
    }

    fn skipped(name: &str, error: &io::Error) {
        curia::warn!("the tree leaves something out", {
            "entry": name,
            "error": error.to_string(),
        });
    }

    // The ignore check of git reads rule files for each path, so it runs on several threads, each
    // with a handle of its own.
    fn mark_ignored(&mut self) {
        let root = self.guard.root();
        if git2::Repository::open(root).is_err() {
            return;
        }
        // One chunk for each thread, so a handle is opened only that often.
        let chunk = self
            .rows
            .len()
            .div_ceil(rayon::current_num_threads())
            .max(1);
        let ignored: Vec<bool> = self
            .rows
            .par_chunks(chunk)
            .flat_map_iter(|rows| {
                let git = git2::Repository::open(root).ok();
                rows.iter().map(move |row| {
                    git.as_ref().is_some_and(|git| {
                        git.is_path_ignored(Path::new(&row.path)).unwrap_or(false)
                    })
                })
            })
            .collect();

        // A folder comes before what it holds.
        let mut folders = HashSet::new();
        for (row, ignored) in self.rows.iter_mut().zip(ignored) {
            let below = row
                .path
                .rsplit_once('/')
                .is_some_and(|(parent, _)| folders.contains(parent));
            row.ignored = ignored || below;
            if row.ignored && row.kind == EntryKind::Folder {
                folders.insert(row.path.clone());
            }
        }
    }

    // The file is read only when its name does not tell.
    pub(crate) fn kind_of(name: &str, file: &Path) -> EntryKind {
        let kind = Self::kind(name);
        if kind == EntryKind::Other
            && TextFile::by_name(name).is_none()
            && TextFile::by_content(file)
        {
            return EntryKind::Text;
        }
        kind
    }

    pub fn kind(name: &str) -> EntryKind {
        let end = name
            .rsplit_once('.')
            .map(|(_, end)| end.to_ascii_lowercase());
        match end.as_deref() {
            Some("md" | "markdown") => EntryKind::Note,
            Some("html" | "htm") => EntryKind::Artifact,
            Some("png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "avif") => {
                EntryKind::Image
            }
            Some("pdf") => EntryKind::Pdf,
            _ if TextFile::by_name(name) == Some(true) => EntryKind::Text,
            _ => EntryKind::Other,
        }
    }
}
