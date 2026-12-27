use std::fs;
use std::io;
use std::path::Path;

use tauri_plugin_curia::curia;
use walkdir::WalkDir;

use super::{AtomicFile, ExclusiveRename, FileRetry, SetAside};

// Moves and copies files and folders, and never over an entry that is there.
pub struct EntryMover;

impl EntryMover {
    pub fn move_entry(from: &Path, to: &Path) -> Result<(), anyhow::Error> {
        match FileRetry::run(|| ExclusiveRename::run(from, to)) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                anyhow::bail!("an entry with that name is there already")
            }
            Err(e) if e.kind() == io::ErrorKind::CrossesDevices => Self::move_across(from, to),
            Err(e) => Err(FileRetry::explain(e)),
        }
    }

    // Copies a file, or a folder with all that it holds. A link is refused, because a copy of it
    // would not be the same thing.
    pub fn copy(from: &Path, to: &Path) -> Result<(), anyhow::Error> {
        if to.symlink_metadata().is_ok() {
            anyhow::bail!("an entry with that name is there already");
        }
        // What this did not make is never removed.
        if from.is_dir() {
            fs::create_dir(to)?;
            let copied = Self::copy_entries(from, to);
            if copied.is_err() {
                let _ = Self::remove(to);
            }
            return copied;
        }
        Self::copy_file(from, to)
    }

    // True when two paths name one entry, as after a change of only the letter case.
    #[cfg(unix)]
    pub fn same_entry(first: &Path, second: &Path) -> bool {
        use std::os::unix::fs::MetadataExt;

        match (first.symlink_metadata(), second.symlink_metadata()) {
            (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
            _ => false,
        }
    }

    #[cfg(not(unix))]
    pub fn same_entry(first: &Path, second: &Path) -> bool {
        match (fs::canonicalize(first), fs::canonicalize(second)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        }
    }

    // For a move to another drive. The entry gets another name first, so a program that saves
    // under the old name makes a new file there. It goes only after the copy holds the same bytes.
    pub fn move_across(from: &Path, to: &Path) -> Result<(), anyhow::Error> {
        let folder = from.is_dir();
        let aside = SetAside::take(from).map_err(FileRetry::explain)?;
        let moved = Self::copy(aside.path(), to).and_then(|()| {
            if let Err(e) = Self::compare(aside.path(), to) {
                let _ = Self::remove(to);
                return Err(e);
            }
            Self::remove(aside.path()).map_err(|e| {
                // A folder can be partly gone now, so its copy stays.
                if !folder {
                    let _ = Self::remove(to);
                }
                FileRetry::explain(e)
            })
        });
        if moved.is_err()
            && let Err(e) = aside.put_back()
        {
            curia::warn!("an entry did not get its name back", { "error": e.to_string() });
        }
        moved
    }

    fn compare(from: &Path, to: &Path) -> Result<(), anyhow::Error> {
        for entry in WalkDir::new(from) {
            let entry = entry?;
            if entry.file_type().is_file() {
                let relative = entry.path().strip_prefix(from)?;
                let copy = if relative.as_os_str().is_empty() {
                    to.to_path_buf()
                } else {
                    to.join(relative)
                };
                if FileRetry::read(entry.path())? != FileRetry::read(&copy)? {
                    anyhow::bail!("the file changed while it was copied");
                }
            }
        }
        Ok(())
    }

    fn copy_entries(from: &Path, to: &Path) -> Result<(), anyhow::Error> {
        for entry in WalkDir::new(from).min_depth(1) {
            let entry = entry?;
            let target = to.join(entry.path().strip_prefix(from)?);
            if entry.path_is_symlink() {
                anyhow::bail!("the folder holds a link");
            } else if entry.file_type().is_dir() {
                fs::create_dir(&target)?;
            } else {
                Self::copy_file(entry.path(), &target)?;
            }
        }
        Ok(())
    }

    fn copy_file(from: &Path, to: &Path) -> Result<(), anyhow::Error> {
        if from.symlink_metadata()?.is_symlink() {
            anyhow::bail!("this is a link");
        }
        let bytes = FileRetry::read(from).map_err(FileRetry::explain)?;
        if !AtomicFile::create(to, &bytes)? {
            anyhow::bail!("an entry with that name is there already");
        }
        fs::set_permissions(to, fs::metadata(from)?.permissions())?;
        Ok(())
    }

    fn remove(path: &Path) -> io::Result<()> {
        if path.is_dir() {
            FileRetry::run(|| fs::remove_dir_all(path))
        } else {
            FileRetry::run(|| fs::remove_file(path))
        }
    }
}
