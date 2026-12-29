use common::structs::{LookData, RepoPath};
use tauri_plugin_curia::curia;

use super::LookItems;
use crate::services::files::{ItemFile, OpenRepo};

// The look of the entries of a repo. The caller holds the write lock of the repo.
pub struct LookFile {
    file: ItemFile,
}

impl LookFile {
    pub const PATH: &'static str = ".folium/look.json";

    pub fn new(repo: OpenRepo) -> Self {
        Self {
            file: ItemFile::new(repo, Self::PATH),
        }
    }

    // A damaged file gives the defaults. The path is that of a new copy of it.
    pub fn read(&self) -> Result<(LookData, Option<String>), anyhow::Error> {
        let Some(bytes) = self.file.read()? else {
            return Ok((LookData::default(), None));
        };
        match LookItems::decode(&bytes) {
            Some(items) => Ok((items.data(), None)),
            None => Ok((LookData::default(), self.keep(&bytes)?)),
        }
    }

    // Changes the file as it is now, and gives the paths that it wrote.
    pub fn change(
        &self,
        action: impl FnOnce(&mut LookItems) -> Result<(), anyhow::Error>,
    ) -> Result<Vec<String>, anyhow::Error> {
        let mut wrote = Vec::new();
        let old = self.file.read()?;
        let mut items = LookItems::default();
        if let Some(old) = old.as_deref() {
            match LookItems::decode(old) {
                Some(decoded) => items = decoded,
                None => wrote.extend(self.keep(old)?),
            }
        }
        action(&mut items)?;
        if self.file.save(old.as_deref(), &items.encode()?)? {
            wrote.push(Self::PATH.to_string());
        }
        Ok(wrote)
    }

    // Takes what is said about a moved file or folder along. True when it wrote.
    pub fn moved(&self, from: &RepoPath, to: &RepoPath) -> Result<bool, anyhow::Error> {
        self.change_if(|items| items.moved(from, to))
    }

    // For deleted files and folders. True when it wrote.
    pub fn deleted(&self, paths: &[RepoPath]) -> Result<bool, anyhow::Error> {
        self.change_if(|items| {
            paths
                .iter()
                .fold(false, |changed, path| items.deleted(path) | changed)
        })
    }

    // Writes only when the action says that it changed something. A damaged file stays as it is.
    fn change_if(
        &self,
        action: impl FnOnce(&mut LookItems) -> bool,
    ) -> Result<bool, anyhow::Error> {
        let Some(old) = self.file.read()? else {
            return Ok(false);
        };
        let Some(mut items) = LookItems::decode(&old) else {
            self.file.warn_damaged();
            return Ok(false);
        };
        if !action(&mut items) {
            return Ok(false);
        }
        self.file.save(Some(&old), &items.encode()?)
    }

    fn keep(&self, bytes: &[u8]) -> Result<Option<String>, anyhow::Error> {
        let (copy, made) = self.file.keep(bytes)?;
        if made {
            curia::warn!("a damaged look file was copied", { "path": copy.as_str() });
        }
        Ok(made.then(|| copy.to_string()))
    }
}
