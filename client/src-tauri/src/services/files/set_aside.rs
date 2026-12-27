use std::ffi::OsString;
use std::io;
use std::path::{Path, PathBuf};

use common::structs::RepoPath;
use uuid::Uuid;

use super::{ExclusiveRename, FileRetry, FreeName};

// An entry under another name beside its own, so no other program writes to it while it is
// checked and removed. The new name holds the old one: after a crash it can get it back.
pub struct SetAside {
    path: PathBuf,
    original: PathBuf,
}

impl SetAside {
    pub const PREFIX: &'static str = ".folium-move-";
    // Characters that make two names apart.
    const TAG: usize = 8;

    pub fn take(original: &Path) -> io::Result<Self> {
        let Some(name) = original.file_name() else {
            return Err(io::ErrorKind::InvalidInput.into());
        };
        let tag = Uuid::new_v4().simple().to_string();
        let mut aside = OsString::from(format!("{}{}-", Self::PREFIX, &tag[..Self::TAG]));
        aside.push(name);
        let path = original.with_file_name(aside);
        FileRetry::run(|| ExclusiveRename::run(original, &path))?;
        Ok(Self {
            path,
            original: original.to_path_buf(),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    // Gives the path that the entry has now.
    pub fn put_back(&self) -> io::Result<PathBuf> {
        Self::give_name(&self.path, &self.original)
    }

    // The name that an entry had before it was set aside, or None for any other entry. A synced
    // repo can bring a file with such a name, so a name that no note can have, such as `.git`,
    // is never given back.
    pub fn original_of(path: &Path) -> Option<PathBuf> {
        let name = path.file_name()?.to_str()?.strip_prefix(Self::PREFIX)?;
        let (tag, original) = name.split_once('-')?;
        let allowed = !original.starts_with(Self::PREFIX) && RepoPath::new(original).is_ok();
        (tag.len() == Self::TAG && allowed).then(|| path.with_file_name(original))
    }

    // Renames to `wanted`, or to that name with a number when something has it.
    pub fn give_name(from: &Path, wanted: &Path) -> io::Result<PathBuf> {
        let name = wanted.file_name().unwrap_or_default().to_string_lossy();
        let names = if from.is_dir() {
            FreeName::folder(&name)
        } else {
            FreeName::file(&name)
        };
        for candidate in names.candidates() {
            let target = wanted.with_file_name(candidate);
            match FileRetry::run(|| ExclusiveRename::run(from, &target)) {
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
                result => return result.map(|()| target),
            }
        }
        Err(io::ErrorKind::AlreadyExists.into())
    }
}
