use std::collections::BTreeMap;

use common::errors::SyncError;
use git2::{IndexEntry, IndexTime, Oid, Tree, TreeWalkMode, TreeWalkResult};

use super::failure::Failure;

// The files of a tree, and the index entry for one of them.
pub(crate) struct TreeEntries;

impl TreeEntries {
    // Path to mode and blob, for every entry that is not a folder.
    pub fn list(tree: &Tree<'_>) -> Result<BTreeMap<String, (u32, Oid)>, SyncError> {
        let mut files = BTreeMap::new();
        let mut unreadable = false;
        tree.walk(TreeWalkMode::PreOrder, |folder, entry| {
            if entry.kind() != Some(git2::ObjectType::Tree) {
                match entry.name() {
                    Some(name) => {
                        files.insert(
                            format!("{folder}{name}"),
                            (entry.filemode() as u32, entry.id()),
                        );
                    }
                    None => unreadable = true,
                }
            }
            TreeWalkResult::Ok
        })
        .map_err(Failure::git)?;
        if unreadable {
            return Err(SyncError::Git("a file name is not UTF-8".to_string()));
        }
        Ok(files)
    }

    // An index entry with no file times, so git reads the file the next time it looks.
    pub fn index_entry(path: &str, mode: u32, id: Oid) -> IndexEntry {
        IndexEntry {
            ctime: IndexTime::new(0, 0),
            mtime: IndexTime::new(0, 0),
            dev: 0,
            ino: 0,
            mode,
            uid: 0,
            gid: 0,
            file_size: 0,
            id,
            flags: 0,
            flags_extended: 0,
            path: path.as_bytes().to_vec(),
        }
    }
}
