use std::fs;
use std::path::Path;
use std::sync::Arc;

use common::response::{LinkAnswer, LinkPlace};
use common::structs::{EntryKind, Repo, RepoPath};

use super::{FileSet, FoliumLink};
use crate::services::files::{NoteFolder, OpenRepo, Stamp, TreeBuilder};
use crate::services::look::LookService;
use crate::services::repos::RepoService;

// Finds what a link from another app leads to. Any web page can send such a link, so this only
// reads, and only inside the notebooks.
pub struct FoliumLinkFinder {
    repos: Arc<RepoService>,
    looks: Arc<LookService>,
}

impl FoliumLinkFinder {
    pub fn new(repos: Arc<RepoService>, looks: Arc<LookService>) -> Self {
        Self { repos, looks }
    }

    pub async fn find(&self, text: &str) -> Result<LinkAnswer, anyhow::Error> {
        let Some(link) = FoliumLink::parse(text) else {
            return Ok(LinkAnswer::Unreadable);
        };
        let wanted = FileSet::loose(&link.notebook);
        let notebooks: Vec<Repo> = self
            .repos
            .list()
            .await?
            .into_iter()
            .filter(|repo| !repo.missing && FileSet::loose(&repo.name) == wanted)
            .collect();
        let Some(first) = notebooks.first() else {
            return Ok(LinkAnswer::NoNotebook {
                notebook: link.notebook,
            });
        };
        let mut places = Vec::new();
        for notebook in &notebooks {
            places.extend(self.place(&notebook.id, &link.path).await?);
        }
        let notebook = first.name.clone();
        Ok(match places.len() {
            0 => LinkAnswer::NoFile {
                notebook,
                name: FileSet::name_of(link.path.trim_end_matches('/')).to_string(),
            },
            1 => LinkAnswer::Found {
                place: places.remove(0),
            },
            _ => LinkAnswer::Several {
                notebook,
                name: FileSet::title(&places[0].path).to_string(),
                places,
            },
        })
    }

    // The path as it is written, and then as the name of a note without its `.md`.
    async fn place(&self, repo_id: &str, path: &str) -> Result<Option<LinkPlace>, anyhow::Error> {
        let mut candidates = vec![path.to_string()];
        if FileSet::without_md(path) == path {
            candidates.push(format!("{path}.md"));
        }
        for candidate in candidates {
            let Some(candidate) = Self::allowed(&candidate) else {
                continue;
            };
            let found = self
                .repos
                .on_disk(repo_id, move |repo| Ok(Self::on_disk(&repo, &candidate)))
                .await?;
            let Some(found) = found else {
                continue;
            };
            // A folder shows only when it is marked as one artifact.
            if found.kind == EntryKind::Folder
                && !self
                    .looks
                    .get(repo_id)
                    .await?
                    .sets
                    .contains_key(&found.path)
            {
                continue;
            }
            return Ok(Some(found));
        }
        Ok(None)
    }

    // None for a path that leaves the notebook or names something hidden. The attachments of a
    // note are in a hidden folder and can be shown.
    fn allowed(path: &str) -> Option<RepoPath> {
        let path = RepoPath::new(path).ok()?;
        let mut parts = path.as_str().split('/').peekable();
        while let Some(part) = parts.next() {
            let attachments =
                parts.peek().is_some() && part.eq_ignore_ascii_case(NoteFolder::ATTACHMENTS);
            if part.starts_with('.') && !attachments {
                return None;
            }
        }
        Some(path)
    }

    fn on_disk(repo: &OpenRepo, path: &RepoPath) -> Option<LinkPlace> {
        let mut at = repo.guard.root().to_path_buf();
        let mut names = Vec::new();
        for part in path.as_str().split('/') {
            // A link to a folder is not followed, as in the file tree.
            if !names.is_empty() && !fs::symlink_metadata(&at).is_ok_and(|found| found.is_dir()) {
                return None;
            }
            let name = Self::spelled(&at, part)?;
            at.push(&name);
            names.push(name);
        }
        let real = RepoPath::new(&names.join("/")).ok()?;
        let file = repo.guard.target(&real).ok()?;
        let metadata = fs::metadata(&file).ok()?;
        let kind = if !metadata.is_dir() {
            TreeBuilder::kind_of(real.file_name(), &file)
        } else if fs::symlink_metadata(&at).is_ok_and(|found| found.is_dir()) {
            EntryKind::Folder
        } else {
            return None;
        };
        Some(LinkPlace {
            repo_id: repo.id.clone(),
            path: real.to_string(),
            kind,
            modified_ms: Stamp::millis(&metadata),
        })
    }

    // The name in the folder that `part` means, as the disk spells it. The same letters come
    // before another form of an accent, and that before another case. The folder is listed, so
    // that a short name of Windows names nothing.
    fn spelled(folder: &Path, part: &str) -> Option<String> {
        let exact = FileSet::exact(part);
        let loose = FileSet::loose(part);
        fs::read_dir(folder)
            .ok()?
            .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
            .filter_map(|name| {
                let rank = if name == part {
                    0
                } else if FileSet::exact(&name) == exact {
                    1
                } else if FileSet::loose(&name) == loose {
                    2
                } else {
                    return None;
                };
                Some((rank, name))
            })
            .min()
            .map(|(_, name)| name)
    }
}
