use std::sync::Arc;

use common::request::SearchRequest;
use common::response::SearchResponse;
use common::structs::{EntryKind, FolderHit, SearchField, SearchHit, SearchKind};
use tauri_plugin_curia::curia;

use super::{FolderSearch, RankedHit, RepoSearch, SearchRank, SearchWords};
use crate::services::files::FileService;
use crate::services::links::{FileSet, LinkService, RepoIndex};
use crate::services::repos::RepoService;

// The one way to search: notes, artifacts, notebooks and folders in one answer.
pub struct SearchService {
    repos: Arc<RepoService>,
    links: Arc<LinkService>,
    // The index knows files only, so the folders come from the tree.
    files: Arc<FileService>,
}

impl SearchService {
    pub fn new(repos: Arc<RepoService>, links: Arc<LinkService>, files: Arc<FileService>) -> Self {
        Self {
            repos,
            links,
            files,
        }
    }

    pub fn new_shared(
        repos: Arc<RepoService>,
        links: Arc<LinkService>,
        files: Arc<FileService>,
    ) -> Arc<Self> {
        Arc::new(Self::new(repos, links, files))
    }

    pub async fn search(&self, request: SearchRequest) -> Result<SearchResponse, anyhow::Error> {
        let files = request.kinds.is_empty()
            || request
                .kinds
                .iter()
                .any(|kind| matches!(kind, SearchKind::Note | SearchKind::Artifact));
        let mut response = if files {
            self.files(&request).await?
        } else {
            SearchResponse::default()
        };
        if request.kinds.contains(&SearchKind::Notebook) {
            response.notebooks = self.notebooks(&request).await?;
        }
        if request.kinds.contains(&SearchKind::Folder) {
            response.folders = self.folders(&request).await?;
        }
        Ok(response)
    }

    // Waits for the first build of the index. When several repos are asked, one whose folder is
    // not there does not stop the others.
    async fn files(&self, request: &SearchRequest) -> Result<SearchResponse, anyhow::Error> {
        let asked = Arc::new(request.clone());
        let mut searches = Vec::new();
        let mut hits: Vec<(usize, RankedHit)> = Vec::new();
        for repo_id in &request.repo_ids {
            self.repos.root(repo_id)?;
            let (id, asked) = (repo_id.clone(), asked.clone());
            let search = move |index: &RepoIndex| RepoSearch::new(index, &id, &asked);
            let mut search = match self.links.index().ask(repo_id, None, search).await {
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
            // The index is free again here: reading many files must not hold up its changes.
            let (search, found) = tokio::task::spawn_blocking(move || {
                let found = search.hits();
                (search, found)
            })
            .await?;
            let number = searches.len();
            hits.extend(found.into_iter().map(|hit| (number, hit)));
            searches.push(search);
        }

        let request = asked;
        let response =
            tokio::task::spawn_blocking(move || Self::answer(&request, &searches, hits)).await?;
        Ok(response)
    }

    // Puts the hits of all notebooks in order, counts them and keeps the best.
    fn answer(
        request: &SearchRequest,
        searches: &[RepoSearch],
        mut hits: Vec<(usize, RankedHit)>,
    ) -> SearchResponse {
        if SearchWords::new(&request.query).is_empty() {
            hits.sort_by(|(_, a), (_, b)| a.order_by_time(b));
        } else {
            let from = request.from_path.as_deref().map(FileSet::folder_of);
            hits.sort_by(|(_, a), (_, b)| a.order(b, from));
        }
        let found = hits.len() as u32;
        let matches = hits.iter().map(|(_, ranked)| ranked.hit.matches).sum();
        // The count under the search box is of notes.
        let notes = hits
            .iter()
            .filter(|(_, ranked)| ranked.hit.kind == EntryKind::Note)
            .count() as u32;
        if request.limit > 0 {
            hits.truncate(request.limit as usize);
        }
        let hits: Vec<SearchHit> = hits
            .into_iter()
            .map(|(number, ranked)| searches[number].finish(ranked))
            .collect();
        SearchResponse {
            hits,
            found,
            matches,
            notes,
            notebooks: Vec::new(),
            folders: Vec::new(),
        }
    }

    // A move stays in its notebook, and a folder hit names none: only the first one is asked.
    async fn folders(&self, request: &SearchRequest) -> Result<Vec<FolderHit>, anyhow::Error> {
        let Some(repo_id) = request.repo_ids.first() else {
            return Ok(Vec::new());
        };
        let entries = self.files.tree(repo_id).await?;
        Ok(FolderSearch::find(&entries, request))
    }

    // The ids of the asked notebooks whose name holds every word, the best first.
    async fn notebooks(&self, request: &SearchRequest) -> Result<Vec<String>, anyhow::Error> {
        let words = SearchWords::new(&request.query);
        let all = SearchField::all();
        let fields = if request.fields.is_empty() {
            &all
        } else {
            &request.fields
        };
        let mut found: Vec<_> = self
            .repos
            .list()
            .await?
            .into_iter()
            .filter(|repo| request.repo_ids.contains(&repo.id))
            .filter_map(|repo| {
                let rank = SearchRank::of(&words, &repo.name, "", fields);
                rank.left().is_empty().then_some((rank, repo.name, repo.id))
            })
            .collect();
        found.sort();
        Ok(found.into_iter().map(|(_, _, id)| id).collect())
    }
}
