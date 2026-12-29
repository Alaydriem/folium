use std::cmp::Ordering;

use common::structs::{SearchField, SearchGroup};

use super::{SearchWords, TextFold};

// How well the name of a file, which is its title and its folder, answers the words. The better
// rank is the smaller one. Equal ranks leave the order to the rest of the sort key.
#[derive(Debug, Clone)]
pub struct SearchRank {
    level: u8,
    left: Vec<String>,
}

impl SearchRank {
    const TITLE_IS_QUERY: u8 = 0;
    const TITLE_STARTS_WITH_QUERY: u8 = 1;
    const ALL_IN_TITLE: u8 = 2;
    const TITLE_IN_QUERY: u8 = 3;
    const ALL_IN_NAME: u8 = 4;
    const SOME_IN_TEXT: u8 = 5;
    const ALL_IN_FOLDER: u8 = 6;

    pub fn of(words: &SearchWords, title: &str, folder: &str, fields: &[SearchField]) -> Self {
        let folded = |field, text| {
            if fields.contains(&field) {
                TextFold::fold(text)
            } else {
                String::new()
            }
        };
        let title = folded(SearchField::Title, title);
        let folder = folded(SearchField::Folder, folder);
        let words = words.words();
        let left: Vec<String> = words
            .iter()
            .filter(|word| !title.contains(word.as_str()) && !folder.contains(word.as_str()))
            .cloned()
            .collect();
        let query = words.join(" ");
        let level = if words.is_empty() {
            Self::ALL_IN_TITLE
        } else if !left.is_empty() {
            Self::SOME_IN_TEXT
        } else if title == query {
            Self::TITLE_IS_QUERY
        } else if title.starts_with(&query) {
            Self::TITLE_STARTS_WITH_QUERY
        } else if words.iter().all(|word| title.contains(word.as_str())) {
            Self::ALL_IN_TITLE
        } else if Self::is_made_of(&title, words) {
            Self::TITLE_IN_QUERY
        } else if words.iter().any(|word| title.contains(word.as_str())) {
            Self::ALL_IN_NAME
        } else {
            Self::ALL_IN_FOLDER
        };
        Self { level, left }
    }

    // Whether the title is one of the words, or has none but those.
    fn is_made_of(title: &str, words: &[String]) -> bool {
        let typed = |part: &str| words.iter().any(|word| word == part);
        !title.is_empty() && (typed(title) || title.split_whitespace().all(typed))
    }

    // The words that are not in the name, which only the text can still hold.
    pub fn left(&self) -> &[String] {
        &self.left
    }

    // The rank of a hit by folder whose text holds every word too.
    pub fn in_text(&self) -> Self {
        Self {
            level: Self::SOME_IN_TEXT,
            left: self.left.clone(),
        }
    }

    pub fn group(&self) -> SearchGroup {
        match self.level {
            Self::SOME_IN_TEXT => SearchGroup::Text,
            Self::ALL_IN_FOLDER => SearchGroup::Folder,
            _ => SearchGroup::Name,
        }
    }

    // With one query, fewer words left means more words in the name.
    fn key(&self) -> (u8, usize) {
        (self.level, self.left.len())
    }
}

impl PartialEq for SearchRank {
    fn eq(&self, other: &Self) -> bool {
        self.key() == other.key()
    }
}

impl Eq for SearchRank {}

impl PartialOrd for SearchRank {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for SearchRank {
    fn cmp(&self, other: &Self) -> Ordering {
        self.key().cmp(&other.key())
    }
}
