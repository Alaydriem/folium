use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use tauri_plugin_curia::curia;
use uuid::Uuid;
use walkdir::WalkDir;

use super::{AtomicFile, SetAside};

// Cleans up what a stop in the middle of a write or a move left behind. The caller holds the
// write lock of the repo, so nothing of Folium is in progress there.
pub struct RepoRecovery;

impl RepoRecovery {
    // A younger temporary file can belong to another Folium that is writing now.
    const OLD: Duration = Duration::from_secs(24 * 60 * 60);

    // Whether each entry that was set aside has its name again. If not, a note can look deleted.
    pub fn run(root: &Path) -> bool {
        let found: Vec<PathBuf> = WalkDir::new(root)
            .min_depth(1)
            .into_iter()
            .filter_entry(|entry| !entry.file_name().eq_ignore_ascii_case(".git"))
            .filter_map(Result::ok)
            .map(walkdir::DirEntry::into_path)
            .filter(|path| Self::is_ours(path.file_name()))
            .collect();
        // Deepest first, so a folder gets its name back after what it holds.
        let mut whole = true;
        for path in found.iter().rev() {
            whole &= Self::restore(path);
            Self::remove_old(path);
        }
        whole
    }

    // Only the entries of `folder` itself.
    pub fn restore_moved(folder: &Path) {
        let Ok(entries) = fs::read_dir(folder) else {
            return;
        };
        for entry in entries.filter_map(Result::ok) {
            Self::restore(&entry.path());
        }
    }

    fn is_ours(name: Option<&OsStr>) -> bool {
        name.and_then(OsStr::to_str).is_some_and(|name| {
            name.starts_with(SetAside::PREFIX) || name.starts_with(AtomicFile::TEMP_PREFIX)
        })
    }

    fn restore(path: &Path) -> bool {
        let Some(original) = SetAside::original_of(path) else {
            return true;
        };
        match SetAside::give_name(path, &original) {
            Ok(_) => true,
            Err(e) => {
                curia::warn!("an entry did not get its name back", { "error": e.to_string() });
                false
            }
        }
    }

    // Only a file whose name is exactly the one that `AtomicFile` makes.
    fn remove_old(path: &Path) {
        let ours = path
            .file_name()
            .and_then(OsStr::to_str)
            .and_then(|name| name.strip_prefix(AtomicFile::TEMP_PREFIX))
            .is_some_and(|id| id.len() == 36 && Uuid::parse_str(id).is_ok());
        let old = path.symlink_metadata().is_ok_and(|metadata| {
            metadata.is_file()
                && metadata
                    .modified()
                    .ok()
                    .and_then(|modified| modified.elapsed().ok())
                    .is_some_and(|age| age > Self::OLD)
        });
        if ours
            && old
            && let Err(e) = fs::remove_file(path)
        {
            curia::warn!("an old temporary file stays", { "error": e.to_string() });
        }
    }
}
