use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use common::structs::SearchHit;
use rayon::prelude::*;
use tauri_plugin_curia::curia;

use super::TextFold;
use crate::services::files::{FileRetry, SourceText, TreeBuilder};
use crate::services::links::{ChoiceFinder, FileSet, RepoIndex, Sentence};

// One search in a repo: the names of all its files and the text of its notes. It takes from the
// index what it needs, and then reads only the notes that can hold the query.
pub struct NoteSearch {
    root: PathBuf,
    repo_id: String,
    // Without case and accents.
    query: String,
    // Each file that can be a hit, and whether its text can hold the query.
    files: Vec<(String, bool)>,
    reads: Arc<AtomicU64>,
}

impl NoteSearch {
    pub fn new(index: &RepoIndex, repo_id: &str, query: &str) -> Self {
        let query = TextFold::fold(query);
        let files = if query.trim().is_empty() {
            Vec::new()
        } else {
            let notes: HashSet<String> = index.candidates(&query).into_iter().collect();
            index
                .files()
                .paths()
                .filter_map(|path| {
                    let can_hold = notes.contains(path);
                    (can_hold || Self::is_named(path, &query)).then(|| (path.to_string(), can_hold))
                })
                .collect()
        };
        Self {
            root: index.root().to_path_buf(),
            repo_id: repo_id.to_string(),
            query,
            files,
            reads: index.read_counter(),
        }
    }

    // In no order.
    pub fn hits(&self) -> Vec<SearchHit> {
        self.files
            .par_iter()
            .filter_map(|(path, can_hold)| self.hit(path, *can_hold))
            .collect()
    }

    fn is_named(path: &str, query: &str) -> bool {
        TextFold::fold(ChoiceFinder::title(path)).contains(query)
    }

    fn hit(&self, path: &str, can_hold: bool) -> Option<SearchHit> {
        let name_match = Self::is_named(path, &self.query);
        let text = can_hold.then(|| self.read(path)).flatten();
        let folded = text.as_deref().map(TextFold::fold).unwrap_or_default();
        let matches = folded.matches(&self.query).count() as u32;
        if !name_match && matches == 0 {
            return None;
        }
        let mut hit = SearchHit {
            repo_id: self.repo_id.clone(),
            path: path.to_string(),
            title: ChoiceFinder::title(path).to_string(),
            kind: TreeBuilder::kind(FileSet::name_of(path)),
            name_match,
            matches,
            excerpt: String::new(),
            at: None,
            ranges: Vec::new(),
        };
        if let Some(text) = text.filter(|_| matches > 0) {
            self.excerpt(&mut hit, &text, &folded);
        }
        Some(hit)
    }

    fn read(&self, path: &str) -> Option<String> {
        self.reads.fetch_add(1, Ordering::Relaxed);
        match FileRetry::read(&self.root.join(path)) {
            Ok(bytes) => SourceText::decode(&bytes).map(|source| source.text()),
            Err(e) => {
                curia::warn!("left a note out of a search", {
                    "repo_id": self.repo_id.as_str(),
                    "path": path,
                    "error": e.to_string(),
                });
                None
            }
        }
    }

    // The sentence of the first match, with every match that is in it.
    fn excerpt(&self, hit: &mut SearchHit, text: &str, folded: &str) {
        let Some(found) = folded.find(&self.query) else {
            return;
        };
        // Folding keeps every line end, so the line has the same number in both texts.
        let number = folded[..found].matches('\n').count();
        let mut offset = 0;
        for (index, line) in text.split('\n').enumerate() {
            if index < number {
                offset += line.len() + 1;
                continue;
            }
            let matches = TextFold::new(line).matches(&self.query);
            let Some(first) = matches.first() else {
                return;
            };
            let excerpt = Sentence::around(line, first.clone());
            let units = |text: &str| text.encode_utf16().count() as u32;
            hit.at = Some(units(&text[..offset + first.start]));
            hit.ranges = matches
                .iter()
                .filter(|range| range.start >= excerpt.start && range.end <= excerpt.end)
                .map(|range| {
                    (
                        units(&line[excerpt.start..range.start]),
                        units(&line[excerpt.start..range.end]),
                    )
                })
                .collect();
            hit.excerpt = line[excerpt].to_string();
            return;
        }
    }
}
