use std::collections::BTreeMap;

use common::errors::SyncError;
use git2::{Oid, Repository};

use super::failure::Failure;

// Writes a tree from a list of files, folder by folder. It does not go through the index, which
// refuses some names that another system made and, on some systems, folds two names into one.
pub(crate) struct TreeWriter;

impl TreeWriter {
    // Each entry is a path, its mode and its object.
    pub fn write(repo: &Repository, files: &[(&str, u32, Oid)]) -> Result<Oid, SyncError> {
        let mut builder = repo.treebuilder(None).map_err(Failure::git)?;
        let mut folders: BTreeMap<&str, Vec<(&str, u32, Oid)>> = BTreeMap::new();
        for &(path, mode, id) in files {
            match path.split_once('/') {
                Some((folder, rest)) => folders.entry(folder).or_default().push((rest, mode, id)),
                None => {
                    builder
                        .insert(path, id, mode as i32)
                        .map_err(Failure::git)?;
                }
            }
        }
        for (folder, inner) in folders {
            let id = Self::write(repo, &inner)?;
            builder.insert(folder, id, 0o040000).map_err(Failure::git)?;
        }
        builder.write().map_err(Failure::git)
    }
}
