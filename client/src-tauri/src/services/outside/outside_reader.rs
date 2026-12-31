use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use common::response::OutsideInfo;
use common::structs::RepoPath;

use super::OutsideBoard;
use crate::services::repos::RepoService;

// Reads where an outside file is. The page knows such a file only by an id and a path below the
// top folder.
pub struct OutsideReader {
    repos: Arc<RepoService>,
}

impl OutsideReader {
    pub fn new(repos: Arc<RepoService>) -> Self {
        Self { repos }
    }

    pub async fn read(&self, id: &str, path: RepoPath) -> Result<OutsideInfo, anyhow::Error> {
        if !OutsideBoard::is_outside(id) {
            anyhow::bail!("only a file outside a notebook is described here");
        }
        let repos = self.repos.clone();
        let id = id.to_string();
        tokio::task::spawn_blocking(move || match repos.outside().top(&id)? {
            Some(top) => Self::on_disk(&top, &path),
            None => Ok(Self::unknown()),
        })
        .await?
    }

    fn on_disk(top: &Path, path: &RepoPath) -> Result<OutsideInfo, anyhow::Error> {
        let file = path.to_path(top);
        match fs::metadata(&file) {
            Ok(found) if found.is_file() => {}
            Ok(_) => return Ok(Self::gone()),
            // A file can also stand where a folder of the path was.
            Err(e)
                if matches!(
                    e.kind(),
                    io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
                ) =>
            {
                return Ok(Self::gone());
            }
            Err(e) => return Err(e.into()),
        }
        // By its parts, so that each separator is the one of the system.
        let full: PathBuf = file
            .parent()
            .ok_or_else(|| anyhow::anyhow!("the file has no folder"))?
            .components()
            .collect();
        let full = full.to_string_lossy().into_owned();
        let shown = match top.file_name() {
            Some(name) => {
                let mut shown = name.to_string_lossy().into_owned();
                // A dot folder says little without the folder that holds it.
                if shown.starts_with('.')
                    && let Some(holder) = top.parent().and_then(Path::file_name)
                {
                    shown = format!("{}/{shown}", holder.to_string_lossy());
                }
                if let Some((folders, _)) = path.as_str().rsplit_once('/') {
                    shown = format!("{shown}/{folders}");
                }
                shown
            }
            // A drive has no name.
            None => full.clone(),
        };
        Ok(OutsideInfo {
            shown,
            full,
            gone: false,
            unknown: false,
        })
    }

    fn gone() -> OutsideInfo {
        OutsideInfo {
            shown: String::new(),
            full: String::new(),
            gone: true,
            unknown: false,
        }
    }

    fn unknown() -> OutsideInfo {
        OutsideInfo {
            gone: false,
            unknown: true,
            ..Self::gone()
        }
    }
}
