use std::path::Path;

use common::errors::SyncError;
use git2::{AttrCheckFlags, AttrValue, Oid, Repository};

use super::failure::Failure;
use super::workdir::Workdir;

// Says whether a file holds one version of itself, in the form that git stores.
pub(crate) struct ContentCheck<'r> {
    repo: &'r Repository,
    workdir: Workdir<'r>,
}

impl<'r> ContentCheck<'r> {
    pub fn new(repo: &'r Repository) -> Result<Self, SyncError> {
        Ok(Self {
            repo,
            workdir: Workdir::new(repo)?,
        })
    }

    // Whether these bytes are what git would store as `id`.
    pub fn holds(&self, path: &str, bytes: &[u8], id: Option<&str>) -> Result<bool, SyncError> {
        let Some(id) = id else {
            return Ok(false);
        };
        let id = Oid::from_str(id).map_err(Failure::git)?;
        let hash =
            |bytes: &[u8]| Oid::hash_object(git2::ObjectType::Blob, bytes).map_err(Failure::git);
        if hash(bytes)? == id || self.workdir.clean_id(path, bytes)? == id {
            return Ok(true);
        }
        // libgit2 leaves line ends alone when the index holds CRLF for the path, and during a
        // checkout the index holds the new version, not the one this file came from.
        Ok(!bytes.contains(&0)
            && self.converts(path)?
            && hash(Self::plain(bytes).as_slice())? == id)
    }

    // Whether git changes CRLF to LF when it stores this path.
    pub fn converts(&self, path: &str) -> Result<bool, SyncError> {
        let attribute = |name: &str| {
            self.repo
                .get_attr_bytes(Path::new(path), name, AttrCheckFlags::default())
                .map(AttrValue::from_bytes)
                .map_err(Failure::git)
        };
        Ok(match attribute("text")? {
            AttrValue::False => false,
            AttrValue::Unspecified => {
                !matches!(attribute("eol")?, AttrValue::Unspecified) || {
                    let config = self.repo.config().map_err(Failure::git)?;
                    let auto = config.get_string("core.autocrlf").unwrap_or_default();
                    auto.eq_ignore_ascii_case("input")
                        || config.get_bool("core.autocrlf").unwrap_or(false)
                }
            }
            _ => true,
        })
    }

    // The bytes with each CRLF as LF.
    pub fn plain(bytes: &[u8]) -> Vec<u8> {
        let mut plain = Vec::with_capacity(bytes.len());
        for (at, byte) in bytes.iter().enumerate() {
            if !(*byte == b'\r' && bytes.get(at + 1) == Some(&b'\n')) {
                plain.push(*byte);
            }
        }
        plain
    }
}
