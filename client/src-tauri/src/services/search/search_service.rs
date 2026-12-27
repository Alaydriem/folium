use std::sync::Arc;

use super::NoteSearch;
use crate::services::links::{LinkService, RepoIndex};
use crate::services::repos::RepoService;
use common::request::SearchRequest;
use common::response::SearchResponse;
use common::structs::EntryKind;
use tauri_plugin_curia::curia;

pub struct SearchService {
    repos: Arc<RepoService>,
    links: Arc<LinkService>,
}

impl SearchService {
    pub fn new(repos: Arc<RepoService>, links: Arc<LinkService>) -> Self {
        Self { repos, links }
    }

    pub fn new_shared(repos: Arc<RepoService>, links: Arc<LinkService>) -> Arc<Self> {
        Arc::new(Self::new(repos, links))
    }

    // Waits for the first build of the index. When several repos are asked, one whose folder is
    // not there does not stop the others.
    pub async fn search(&self, request: SearchRequest) -> Result<SearchResponse, anyhow::Error> {
        let mut hits = Vec::new();
        for repo_id in &request.repo_ids {
            self.repos.root(repo_id)?;
            let (id, query) = (repo_id.clone(), request.query.clone());
            let search = move |index: &RepoIndex| NoteSearch::new(index, &id, &query);
            let search = match self.links.index().ask(repo_id, None, search).await {
                Ok(search) => search,
                Err(e) if request.repo_ids.len() > 1 => {
                    curia::warn!("a repo is left out of a search", {
                        "repo_id": repo_id.as_str(),
                        "error": e.to_string(),
                    });
                    continue;
                }
                Err(e) => return Err(e),
            };
            // The index is free again here: reading many notes must not hold up its changes.
            hits.extend(tokio::task::spawn_blocking(move || search.hits()).await?);
        }
        hits.sort_by(|a, b| {
            (
                !a.name_match,
                std::cmp::Reverse(a.matches),
                &a.title,
                &a.path,
            )
                .cmp(&(
                    !b.name_match,
                    std::cmp::Reverse(b.matches),
                    &b.title,
                    &b.path,
                ))
        });
        Ok(SearchResponse {
            matches: hits.iter().map(|hit| hit.matches).sum(),
            // The count under the search box is of notes.
            notes: hits
                .iter()
                .filter(|hit| hit.kind == EntryKind::Note)
                .count() as u32,
            hits,
        })
    }
}
