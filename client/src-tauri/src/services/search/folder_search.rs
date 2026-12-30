use std::collections::HashMap;

use common::request::SearchRequest;
use common::structs::{EntryKind, FolderHit, SearchField, TreeEntry};

use super::{SearchRank, SearchWords, TextFold};
use crate::services::links::FileSet;

// The folders of one notebook that a move can go to, the best answer to the words first. Without
// words they stand as in the file list, after the top of the notebook. Words with a slash are a
// path, and the folder of exactly that path comes first.
pub struct FolderSearch;

impl FolderSearch {
    pub fn find(entries: &[TreeEntry], request: &SearchRequest) -> Vec<FolderHit> {
        // A slash at an end of the words says nothing.
        let typed: Vec<&str> = request
            .query
            .split('/')
            .map(str::trim)
            .filter(|part| !part.is_empty())
            .collect();
        let parts: Vec<SearchWords> = typed.iter().map(|part| SearchWords::new(part)).collect();
        // The name of a folder answers the words after the last slash.
        let words = SearchWords::new(typed.last().copied().unwrap_or(""));
        let path: Vec<String> = typed.iter().map(|part| TextFold::fold(part)).collect();
        let all = SearchField::all();
        let fields = if request.fields.is_empty() {
            &all
        } else {
            &request.fields
        };
        let below = Self::below(entries);
        let top = FolderHit {
            path: String::new(),
            files: Self::at_top(entries),
        };
        let folders = entries
            .iter()
            .filter(|entry| entry.kind == EntryKind::Folder)
            .map(|entry| FolderHit {
                path: entry.path.clone(),
                files: below.get(entry.path.as_str()).copied().unwrap_or(0),
            });
        let mut found: Vec<_> = std::iter::once(top)
            .chain(folders)
            .filter(|folder| Self::can_take(&folder.path, &request.moving))
            .filter(|folder| parts.len() < 2 || Self::holds(&folder.path, &parts, fields))
            .filter_map(|folder| {
                let name = FileSet::name_of(&folder.path);
                let parent = FileSet::folder_of(&folder.path);
                let rank = SearchRank::of(&words, name, parent, fields);
                let part = !Self::has_whole_words(name, &words);
                let other = !folder
                    .path
                    .split('/')
                    .map(TextFold::fold)
                    .eq(path.iter().cloned());
                rank.left()
                    .is_empty()
                    .then_some(((other, rank), part, folder))
            })
            .collect();
        if !words.is_empty() {
            // Among equal ranks a whole word says more than the start of one. The sort is
            // stable, so the order of the list decides last.
            found.sort_by(|(a, a_part, first), (b, b_part, second)| {
                a.cmp(b).then_with(|| a_part.cmp(b_part)).then_with(|| {
                    let length = |folder: &FolderHit| folder.path.chars().count();
                    length(first).cmp(&length(second))
                })
            });
        }
        found.into_iter().map(|(_, _, folder)| folder).collect()
    }

    // Whether the parts of a typed path are in the names of the path, in their order, and the last
    // part in the name of the folder itself.
    fn holds(path: &str, parts: &[SearchWords], fields: &[SearchField]) -> bool {
        let has = |name: &String, part: &SearchWords| {
            part.words().iter().all(|word| name.contains(word.as_str()))
        };
        let mut names: Vec<String> = path.split('/').map(TextFold::fold).collect();
        let (Some(name), Some((last, above))) = (names.pop(), parts.split_last()) else {
            return false;
        };
        let mut names = names.iter();
        fields.contains(&SearchField::Title)
            && fields.contains(&SearchField::Folder)
            && has(&name, last)
            && above.iter().all(|part| names.any(|name| has(name, part)))
    }

    // The notes, artifacts and text files below each folder, at any depth, as the file list counts them.
    fn below(entries: &[TreeEntry]) -> HashMap<&str, u32> {
        let mut counts = HashMap::new();
        for entry in entries.iter().filter(|entry| Self::counts(entry)) {
            let mut folder = FileSet::folder_of(&entry.path);
            while !folder.is_empty() {
                *counts.entry(folder).or_insert(0) += 1;
                folder = FileSet::folder_of(folder);
            }
        }
        counts
    }

    // The notes, artifacts and text files that stand at the top itself.
    fn at_top(entries: &[TreeEntry]) -> u32 {
        entries
            .iter()
            .filter(|entry| !entry.path.contains('/') && Self::counts(entry))
            .count() as u32
    }

    fn counts(entry: &TreeEntry) -> bool {
        matches!(
            entry.kind,
            EntryKind::Note | EntryKind::Artifact | EntryKind::Text
        )
    }

    // A folder that moves, and what it holds, is never a target. Another folder is one as long as
    // one of the paths is not in it already.
    fn can_take(folder: &str, moving: &[String]) -> bool {
        let moves = |path: &String| {
            folder
                .strip_prefix(path.as_str())
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        };
        if moving.iter().any(moves) {
            return false;
        }
        moving.is_empty() || moving.iter().any(|path| FileSet::folder_of(path) != folder)
    }

    fn has_whole_words(name: &str, words: &SearchWords) -> bool {
        let name = format!(" {} ", TextFold::fold(name));
        words
            .words()
            .iter()
            .all(|word| name.contains(&format!(" {word} ")))
    }
}
