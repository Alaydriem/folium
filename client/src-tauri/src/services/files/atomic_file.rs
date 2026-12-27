use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use uuid::Uuid;

use super::{FileRetry, SourceText};

// The one way Folium writes a file in a repo: the old bytes or the new bytes, never a part.
pub struct AtomicFile;

impl AtomicFile {
    pub const TEMP_PREFIX: &'static str = ".folium-tmp-";

    pub fn write(path: &Path, bytes: &[u8]) -> Result<(), anyhow::Error> {
        let temp = Self::temporary(path, bytes)?;
        let renamed = FileRetry::run(|| fs::rename(&temp, path));
        if renamed.is_err() {
            let _ = fs::remove_file(&temp);
        }
        renamed.map_err(FileRetry::explain)
    }

    // Writes only when the file still has the version `expected`. False means that it does not.
    pub fn replace(path: &Path, bytes: &[u8], expected: &str) -> Result<bool, anyhow::Error> {
        let temp = Self::temporary(path, bytes)?;
        // The check is inside the retry, so it runs again directly before each rename.
        let replaced = FileRetry::run(|| match fs::read(path) {
            Ok(current) if SourceText::version_of(&current) == expected => {
                fs::rename(&temp, path).map(|()| true)
            }
            Ok(_) => Ok(false),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
            Err(e) => Err(e),
        });
        if !matches!(replaced, Ok(true)) {
            let _ = fs::remove_file(&temp);
        }
        replaced.map_err(FileRetry::explain)
    }

    // Writes a new file. False means that the name is in use, and that file is left as it is.
    pub fn create(path: &Path, bytes: &[u8]) -> Result<bool, anyhow::Error> {
        if path.symlink_metadata().is_ok() {
            return Ok(false);
        }
        let temp = Self::temporary(path, bytes)?;
        // A hard link cannot take the place of a file that is there.
        let linked = fs::hard_link(&temp, path);
        let _ = fs::remove_file(&temp);
        match linked {
            Ok(()) => Ok(true),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => Ok(false),
            // Not every file system has hard links.
            Err(_) => Self::create_in_place(path, bytes),
        }
    }

    fn create_in_place(path: &Path, bytes: &[u8]) -> Result<bool, anyhow::Error> {
        let mut file = match File::create_new(path) {
            Ok(file) => file,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Ok(false),
            Err(e) => return Err(FileRetry::explain(e)),
        };
        if let Err(e) = file.write_all(bytes).and_then(|()| file.sync_all()) {
            drop(file);
            let _ = fs::remove_file(path);
            return Err(e.into());
        }
        Ok(true)
    }

    // A file beside `path` with the new bytes and the permissions of the old file.
    fn temporary(path: &Path, bytes: &[u8]) -> Result<PathBuf, anyhow::Error> {
        let permissions = match fs::metadata(path) {
            Ok(metadata) if metadata.is_dir() => anyhow::bail!("a folder has that name"),
            Ok(metadata) if metadata.permissions().readonly() => {
                anyhow::bail!("the file is read-only")
            }
            Ok(metadata) => Some(metadata.permissions()),
            Err(_) => None,
        };
        let temp = path.with_file_name(format!("{}{}", Self::TEMP_PREFIX, Uuid::new_v4()));
        let written = File::create_new(&temp).and_then(|mut file| {
            file.write_all(bytes)?;
            if let Some(permissions) = permissions {
                file.set_permissions(permissions)?;
            }
            file.sync_all()
        });
        if let Err(e) = written {
            let _ = fs::remove_file(&temp);
            return Err(e.into());
        }
        Ok(temp)
    }
}
