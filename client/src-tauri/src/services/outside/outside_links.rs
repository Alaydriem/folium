use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use common::response::LinkPlace;
use common::structs::{EntryKind, Link, NoteLinks, RepoPath, ResolvedLink};
use tauri_plugin_curia::curia;

use super::OutsideFinder;
use crate::services::files::{NoteFolder, PathGuard};
use crate::services::links::{DiskPlace, FileSet, IndexKeeper, LinkForm, LinkResolver, NoteParser};
use crate::services::repos::RepoService;

// Where a link of an outside file goes: to a file below its top folder, or to the note of a
// notebook when a notebook holds that note, or for a `[[name]]` that is not there, to the notes
// of that name in the notebooks.
pub struct OutsideLinks {
    repos: Arc<RepoService>,
    index: Arc<IndexKeeper>,
}

impl OutsideLinks {
    pub fn new(repos: Arc<RepoService>, index: Arc<IndexKeeper>) -> Self {
        Self { repos, index }
    }

    pub async fn resolve(
        &self,
        id: &str,
        raw: String,
        from: RepoPath,
    ) -> Result<ResolvedLink, anyhow::Error> {
        let (form, target, heading) = match NoteParser::parse(&raw).into_iter().next() {
            Some(link) => (link.form, link.target, link.heading),
            None => (LinkForm::Wiki, raw.trim().to_string(), None),
        };
        let notebooks = OutsideFinder::notebooks(&self.repos).await?;
        let repos = self.repos.clone();
        let id = id.to_string();
        let (found, note) = tokio::task::spawn_blocking(move || {
            let guard = PathGuard::new(repos.place(&id)?)?;
            let candidates = Self::candidates(form, &from, &target)?;
            let found = Self::first(&id, &guard, form, &candidates);
            let note = match &found {
                Some(found) => Self::of_notebook(&repos, &notebooks, &guard, found)?,
                None => None,
            };
            Ok::<_, anyhow::Error>((found, note))
        })
        .await??;
        let (path, places) = match (found, note) {
            (_, Some(note)) => (None, vec![note]),
            (Some(found), None) => (Some(found.path), Vec::new()),
            (None, None) if form == LinkForm::Wiki => (None, self.in_notebooks(raw).await?),
            (None, None) => (None, Vec::new()),
        };
        Ok(ResolvedLink {
            path,
            heading,
            choices: Vec::new(),
            places,
        })
    }

    // The links of the text of a file, as the panel of a note lists them. No other file links to
    // it as far as Folium knows, which has no index of the folder.
    pub async fn note_links(
        &self,
        id: &str,
        from: RepoPath,
        text: &str,
    ) -> Result<NoteLinks, anyhow::Error> {
        let mut known: HashMap<&str, ResolvedLink> = HashMap::new();
        let mut outgoing = Vec::new();
        for link in NoteParser::parse(text) {
            let raw = &text[link.span.clone()];
            let found = match known.get(raw) {
                Some(found) => found.clone(),
                None => {
                    let found = self.resolve(id, raw.to_string(), from.clone()).await?;
                    known.insert(raw, found.clone());
                    found
                }
            };
            outgoing.push(Link {
                from_path: from.to_string(),
                to_path: found.path,
                raw: raw.to_string(),
                start: link.start,
                end: link.end,
                sentence: link.sentence,
                choices: Vec::new(),
                place: found.places.into_iter().next(),
            });
        }
        Ok(NoteLinks {
            outgoing,
            incoming: Vec::new(),
        })
    }

    // The note of a notebook that a file found below the top folder is, when a notebook holds it.
    fn of_notebook(
        repos: &RepoService,
        notebooks: &[(String, PathBuf)],
        guard: &PathGuard,
        found: &LinkPlace,
    ) -> Result<Option<LinkPlace>, anyhow::Error> {
        if found.kind != EntryKind::Note {
            return Ok(None);
        }
        let path = RepoPath::new(&found.path)?;
        let real = fs::canonicalize(path.to_path(guard.root()))?;
        let Some((id, path)) = OutsideFinder::notebook_of(notebooks, &real) else {
            return Ok(None);
        };
        let guard = PathGuard::new(repos.root(&id)?)?;
        Ok(DiskPlace::find(&id, &guard, &path))
    }

    // The paths from the top folder that the link can mean, the nearest to the note first. As in
    // a notebook, a note can be named without its ending.
    fn candidates(
        form: LinkForm,
        from: &RepoPath,
        target: &str,
    ) -> Result<Vec<String>, anyhow::Error> {
        let folder = FileSet::folder_of(from.as_str());
        let bases = match form {
            LinkForm::Markdown => LinkResolver::bases(from.as_str(), target).to_vec(),
            LinkForm::Wiki => {
                let attachments = NoteFolder::of(from)?;
                [attachments.as_str(), folder, ""]
                    .into_iter()
                    // `[[#heading]]` names no file, not the folder itself.
                    .map(|base| LinkResolver::join(base, target).filter(|_| !target.is_empty()))
                    .collect()
            }
        };
        Ok(bases
            .into_iter()
            .flatten()
            .flat_map(|base| [base.clone(), format!("{base}.md")])
            .collect())
    }

    // The case as written first, then any case.
    fn first(
        id: &str,
        guard: &PathGuard,
        form: LinkForm,
        candidates: &[String],
    ) -> Option<LinkPlace> {
        let found: Vec<(&String, LinkPlace)> = candidates
            .iter()
            .filter_map(|candidate| {
                let picture = || match form {
                    LinkForm::Markdown => DiskPlace::picture(candidate),
                    LinkForm::Wiki => None,
                };
                let path = DiskPlace::allowed(candidate).or_else(picture)?;
                let place = DiskPlace::find(id, guard, &path)?;
                (place.kind != EntryKind::Folder).then_some((candidate, place))
            })
            .collect();
        let as_written = found.iter().position(|(candidate, place)| {
            FileSet::exact(candidate) == FileSet::exact(&place.path)
        });
        found
            .into_iter()
            .nth(as_written.unwrap_or(0))
            .map(|(_, place)| place)
    }

    // By the rule of a link inside a notebook. A notebook that cannot be asked is left out.
    async fn in_notebooks(&self, raw: String) -> Result<Vec<LinkPlace>, anyhow::Error> {
        let mut places = Vec::new();
        for repo in self.repos.list().await? {
            if repo.missing {
                continue;
            }
            match self.in_notebook(&repo.id, raw.clone()).await {
                Ok(found) => places.extend(found),
                Err(_) => curia::warn!("a notebook was not asked for a link", {
                    "repo_id": repo.id.as_str(),
                }),
            }
        }
        Ok(places)
    }

    async fn in_notebook(
        &self,
        repo_id: &str,
        raw: String,
    ) -> Result<Vec<LinkPlace>, anyhow::Error> {
        let found = self
            .index
            .ask(repo_id, None, move |index| index.resolve(&raw, ""))
            .await?;
        let paths = match found.choices.is_empty() {
            true => found.path.into_iter().collect(),
            false => found.choices,
        };
        if paths.is_empty() {
            return Ok(Vec::new());
        }
        self.repos
            .on_disk(repo_id, move |repo| {
                Ok(paths
                    .iter()
                    .filter_map(|path| RepoPath::new(path).ok())
                    .filter_map(|path| DiskPlace::find(&repo.id, &repo.guard, &path))
                    .collect())
            })
            .await
    }
}
