use std::borrow::Cow;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicU64;

use common::request::SearchRequest;
use common::structs::{SearchField, SearchGroup, SearchHit, SearchKind};
use rayon::prelude::*;
use tauri_plugin_curia::curia;

use super::{RankedHit, SearchExcerpt, SearchRank, SearchWords, TextFold, TextSource};
use crate::services::files::TreeBuilder;
use crate::services::links::{FileSet, LinkWriter, RepoIndex};

// One search in the files of one notebook. It takes from the index what it needs, and then reads
// only the files that a word needs, so that no change of the index waits for them.
pub struct RepoSearch {
    repo_id: String,
    // Each word once.
    words: Vec<String>,
    // The files that the names and the search backend do not rule out.
    found: Vec<RankedHit>,
    // The files as they were then, for the links that go to the hits.
    files: Arc<FileSet>,
    from_path: Option<String>,
    // With a limit, only the hits that are given back get an excerpt.
    limited: bool,
    reads: Arc<AtomicU64>,
}

impl RepoSearch {
    pub fn new(index: &RepoIndex, repo_id: &str, request: &SearchRequest) -> Self {
        let query = SearchWords::new(&request.query);
        let mut words = query.words().to_vec();
        words.sort();
        words.dedup();
        let kinds = Self::or(&request.kinds, SearchKind::files);
        let fields = Self::or(&request.fields, SearchField::all);
        let folder = request
            .folder
            .as_deref()
            .map(|folder| folder.trim_end_matches('/'))
            .filter(|folder| !folder.is_empty())
            .map(|folder| format!("{folder}/"));
        let can_hold: Vec<(&String, HashSet<String>)> = if fields.contains(&SearchField::Text) {
            words
                .iter()
                .map(|word| (word, index.candidates(word).into_iter().collect()))
                .collect()
        } else {
            Vec::new()
        };

        let files = index.shared_files();
        let writer = LinkWriter::new(&files);
        let mut found = Vec::new();
        for path in files.paths() {
            let kind = if FileSet::is_note(path) {
                SearchKind::Note
            } else {
                SearchKind::Artifact
            };
            let outside = folder
                .as_deref()
                .is_some_and(|folder| !path.starts_with(folder));
            // The note that asks is not an answer to itself.
            let asking = request.from_path.as_deref() == Some(path);
            if asking || outside || !kinds.contains(&kind) {
                continue;
            }
            let title = FileSet::title(path);
            // Only the folders below the asked one count for a word.
            let below = folder
                .as_deref()
                .and_then(|folder| path.strip_prefix(folder))
                .unwrap_or(path);
            let rank = SearchRank::of(&query, title, FileSet::folder_of(below), &fields);
            let holds = |word: &String| {
                can_hold
                    .iter()
                    .any(|(known, paths)| *known == word && paths.contains(path))
            };
            let needs_text = if rank.left().is_empty() {
                can_hold.iter().any(|(_, paths)| paths.contains(path))
            } else if rank.left().iter().all(holds) {
                true
            } else {
                continue;
            };
            if let Some(from) = request.from_path.as_deref()
                && !LinkWriter::holds(FileSet::without_md(path))
                && !LinkWriter::holds(&writer.shortest(from, path))
            {
                continue;
            }
            let source = needs_text.then(|| Self::source(index, path)).flatten();
            let group = rank.group();
            found.push(RankedHit {
                hit: SearchHit {
                    repo_id: repo_id.to_string(),
                    path: path.to_string(),
                    title: title.to_string(),
                    kind: TreeBuilder::kind(FileSet::name_of(path)),
                    group,
                    matches: 0,
                    excerpt: String::new(),
                    at: None,
                    ranges: Vec::new(),
                    modified_ms: files.modified_ms(path),
                    insert: None,
                },
                rank,
                source,
            });
        }

        Self {
            repo_id: repo_id.to_string(),
            words,
            found,
            files,
            from_path: request.from_path.clone(),
            limited: request.limit > 0,
            reads: index.read_counter(),
        }
    }

    // Reads what the words need and gives the hits, in no order. It gives them once.
    pub fn hits(&mut self) -> Vec<RankedHit> {
        let found = std::mem::take(&mut self.found);
        found
            .into_par_iter()
            .filter_map(|ranked| self.check(ranked))
            .collect()
    }

    // What is made only for a hit that is given back.
    pub fn finish(&self, ranked: RankedHit) -> SearchHit {
        let RankedHit {
            mut hit, source, ..
        } = ranked;
        if self.limited
            && hit.matches > 0
            && let Some(source) = &source
            && let Some(text) = self.read(&hit.path, source)
        {
            self.excerpt(&mut hit, &text, &TextFold::fold(&text));
        }
        if let Some(from) = &self.from_path {
            let target = LinkWriter::new(&self.files).shortest(from, &hit.path);
            hit.insert = Some(format!("[[{target}]]"));
        }
        hit
    }

    // A request that names none asks for all.
    fn or<T: Clone>(named: &[T], all: fn() -> Vec<T>) -> Vec<T> {
        if named.is_empty() {
            all()
        } else {
            named.to_vec()
        }
    }

    // None for a file that has no text to search.
    fn source(index: &RepoIndex, path: &str) -> Option<TextSource> {
        let file: PathBuf = index.root().join(path);
        if FileSet::is_note(path) {
            Some(TextSource::Note(file))
        } else if FileSet::is_page(path) {
            let kept = index.kept_page(path);
            Some(TextSource::Page { file, kept })
        } else {
            None
        }
    }

    // None for a file that does not hold the words after all.
    fn check(&self, mut ranked: RankedHit) -> Option<RankedHit> {
        let text = ranked
            .source
            .as_ref()
            .and_then(|source| self.read(&ranked.hit.path, source));
        let folded = text.as_deref().map(TextFold::fold).unwrap_or_default();
        if !ranked
            .rank
            .left()
            .iter()
            .all(|word| folded.contains(word.as_str()))
        {
            return None;
        }
        let counts: Vec<usize> = self
            .words
            .iter()
            .map(|word| folded.matches(word.as_str()).count())
            .collect();
        ranked.hit.matches = counts.iter().sum::<usize>() as u32;
        // The text holds every word too, which says more than the folder does.
        if ranked.hit.group == SearchGroup::Folder
            && !counts.is_empty()
            && counts.iter().all(|count| *count > 0)
        {
            ranked.rank = ranked.rank.in_text();
            ranked.hit.group = ranked.rank.group();
        }
        if !self.limited
            && ranked.hit.matches > 0
            && let Some(text) = &text
        {
            self.excerpt(&mut ranked.hit, text, &folded);
        }
        // It can borrow the text that the hit holds.
        drop(text);
        Some(ranked)
    }

    fn read<'a>(&self, path: &str, source: &'a TextSource) -> Option<Cow<'a, str>> {
        source.text(&self.reads).unwrap_or_else(|e| {
            curia::warn!("left a note out of a search", {
                "repo_id": self.repo_id.as_str(),
                "path": path,
                "error": e.to_string(),
            });
            None
        })
    }

    fn excerpt(&self, hit: &mut SearchHit, text: &str, folded: &str) {
        let Some(excerpt) = SearchExcerpt::of(text, folded, &self.words) else {
            return;
        };
        // The text of a page is not that of its document, so it has no place there.
        hit.at = (!FileSet::is_page(&hit.path)).then_some(excerpt.at);
        hit.excerpt = excerpt.text;
        hit.ranges = excerpt.ranges;
    }
}
