use std::collections::HashSet;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use common::errors::SyncError;
use common::structs::RepoPath;
use common::structs::sync::backend::SkipReason;
use git2::{AttrCheckFlags, AttrValue, Oid, Repository, build::CheckoutBuilder};
use unicode_normalization::UnicodeNormalization;

use super::content_check::ContentCheck;
use super::failure::Failure;

const LINK_MODE: i32 = 0o120000;
const GITLINK_MODE: i32 = 0o160000;

// The files of the work tree, seen the way git sees them: through the repo's line end rules.
pub(crate) struct Workdir<'r> {
    repo: &'r Repository,
    root: PathBuf,
}

impl<'r> Workdir<'r> {
    const STAGE: &'static str = "folium-stage-";

    pub fn new(repo: &'r Repository) -> Result<Self, SyncError> {
        let root = repo.workdir().ok_or(SyncError::NotARepo)?.to_path_buf();
        Ok(Self { repo, root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    // Two names that a file system may treat as one file give the same key.
    pub fn name_key(path: &str) -> String {
        path.nfc().flat_map(char::to_lowercase).collect()
    }

    // A name that no file on this system can have. Windows also refuses some characters that
    // `RepoPath` accepts, and a tree from another system may hold them.
    pub fn bad_name(path: &str) -> bool {
        RepoPath::new(path).is_err()
            || cfg!(windows) && path.chars().any(|c| c < ' ' || "<>\"|?*".contains(c))
    }

    // Why this entry is never committed or written, if there is a reason.
    pub fn skip_reason(&self, path: &str, mode: i32) -> Result<Option<SkipReason>, SyncError> {
        if mode == GITLINK_MODE {
            return Ok(Some(SkipReason::Submodule));
        }
        if mode == LINK_MODE {
            return Ok(Some(SkipReason::Symlink));
        }
        if Self::bad_name(path) {
            return Ok(Some(SkipReason::BadName));
        }
        let filter = self
            .repo
            .get_attr_bytes(Path::new(path), "filter", AttrCheckFlags::default())
            .map_err(Failure::git)?;
        Ok(match AttrValue::from_bytes(filter) {
            AttrValue::String(_) | AttrValue::Bytes(_) => Some(SkipReason::Filtered),
            _ => None,
        })
    }

    pub fn exists(&self, path: &str) -> bool {
        fs::symlink_metadata(self.root.join(path)).is_ok()
    }

    // Whether the folder holds a file with exactly this name, letter for letter.
    pub fn listed_exactly(&self, path: &str) -> bool {
        let full = self.root.join(path);
        let (Some(folder), Some(name)) = (full.parent(), full.file_name()) else {
            return false;
        };
        match fs::read_dir(folder) {
            Ok(entries) => entries
                .filter_map(Result::ok)
                .any(|e| e.file_name() == name),
            // A folder that cannot be read may hold the file: it is not taken for gone.
            Err(e) => e.kind() != ErrorKind::NotFound,
        }
    }

    // The path on disk. A folder on the way that is a link could lead a write out of the repo.
    pub fn target(&self, path: &str) -> Result<PathBuf, SyncError> {
        let checked = RepoPath::new(path).map_err(Failure::io)?;
        let mut target = self.root.clone();
        let mut parts = checked.as_str().split('/').peekable();
        while let Some(part) = parts.next() {
            target.push(part);
            let linked = parts.peek().is_some()
                && fs::symlink_metadata(&target).is_ok_and(|m| m.file_type().is_symlink());
            if linked {
                return Err(SyncError::Io(format!("a folder of {path} is a link")));
            }
        }
        Ok(target)
    }

    pub fn read(&self, path: &str) -> Result<Option<Vec<u8>>, SyncError> {
        let target = self.target(path)?;
        match fs::read(&target) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            // A folder, or a parent that is a file.
            Err(_) if !target.is_file() => Ok(None),
            Err(e) => Err(Failure::io(format!("{path}: {e}"))),
        }
    }

    // The id these bytes would get if git added them at this path.
    pub fn clean_id(&self, path: &str, bytes: &[u8]) -> Result<Oid, SyncError> {
        let mut writer = self
            .repo
            .blob_writer(Some(Path::new(path)))
            .map_err(Failure::git)?;
        writer.write_all(bytes).map_err(Failure::io)?;
        writer.commit().map_err(Failure::git)
    }

    // Whether these bytes are the blob, with either line end. Unlike `clean_id` it stores
    // nothing, so it can serve a call that only reads.
    pub fn same_content(&self, bytes: &[u8], id: Oid) -> Result<bool, SyncError> {
        let hash = |bytes: &[u8]| Oid::hash_object(git2::ObjectType::Blob, bytes);
        Ok(hash(bytes).map_err(Failure::git)? == id
            || hash(&ContentCheck::plain(bytes)).map_err(Failure::git)? == id)
    }

    // The bytes a checkout of `tree` would put on disk for each path.
    pub fn smudged(
        &self,
        tree: &git2::Tree<'_>,
        paths: &[String],
    ) -> Result<Vec<Vec<u8>>, SyncError> {
        if paths.is_empty() {
            return Ok(Vec::new());
        }
        // Its own folder for each call, with no shared parent: a history read may run beside a
        // merge, and the one that ends first must not remove a folder that the other needs.
        let name = format!("{}{}", Self::STAGE, uuid::Uuid::new_v4().simple());
        let stage = self.repo.path().join(name);
        fs::create_dir_all(&stage).map_err(Failure::io)?;
        let mut checkout = CheckoutBuilder::new();
        checkout
            .force()
            // Every path named is written, also one that the repo has not changed.
            .recreate_missing(true)
            .update_index(false)
            .disable_pathspec_match(true)
            .target_dir(&stage);
        let mut unique = HashSet::new();
        for path in paths.iter().filter(|p| unique.insert(p.as_str())) {
            checkout.path(path.as_str());
        }
        let bytes = self
            .repo
            .checkout_tree(tree.as_object(), Some(&mut checkout))
            .map_err(Failure::git)
            .and_then(|()| {
                paths
                    .iter()
                    .map(|path| {
                        fs::read(stage.join(path)).map_err(|e| Failure::io(format!("{path}: {e}")))
                    })
                    .collect()
            });
        // Also after a failure, which can leave a part of the files.
        self.clear(&stage)?;
        bytes
    }

    // Removes what a process that was killed left behind. A folder that is new may be in use.
    pub fn clear_old_stages(&self) {
        let found = fs::read_dir(self.repo.path());
        for entry in found.into_iter().flatten().flatten() {
            let ours = entry.file_name().to_string_lossy().starts_with(Self::STAGE);
            let old = entry
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|at| at.elapsed().ok())
                .is_some_and(|age| age > Duration::from_secs(3600));
            if ours && old {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }

    // Removes the folders that a removed file leaves empty.
    pub fn prune(&self, target: &Path) {
        let mut folder = target.parent();
        while let Some(current) = folder.filter(|f| *f != self.root) {
            if fs::remove_dir(current).is_err() {
                break;
            }
            folder = current.parent();
        }
    }

    fn clear(&self, folder: &Path) -> Result<(), SyncError> {
        match fs::remove_dir_all(folder) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(e) => Err(Failure::io(e)),
        }
    }
}
