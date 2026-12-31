use std::sync::Arc;

use common::response::{LinkAnswer, LinkPlace};
use common::structs::{EntryKind, Repo};

use super::{DiskPlace, FileSet, FoliumLink};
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
            let Some(candidate) = DiskPlace::allowed(&candidate) else {
                continue;
            };
            let found = self
                .repos
                .on_disk(repo_id, move |repo| {
                    Ok(DiskPlace::find(&repo.id, &repo.guard, &candidate))
                })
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
}
