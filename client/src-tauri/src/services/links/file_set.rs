use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};

use unicode_normalization::UnicodeNormalization;

// The files of one repo that a link can go to, by path and by name.
#[derive(Debug, Clone, Default)]
pub struct FileSet {
    // Each path with the time its file changed, in milliseconds since 1970. 0 when not known.
    paths: BTreeMap<String, i64>,
    // The paths of each file name, under its name without case.
    names: HashMap<String, Vec<String>>,
}

impl FileSet {
    pub fn new() -> Self {
        Self::default()
    }

    // The form two names are compared in. A Mac writes accents as separate marks.
    pub fn exact(text: &str) -> Cow<'_, str> {
        if text.is_ascii() {
            Cow::Borrowed(text)
        } else {
            Cow::Owned(text.nfc().collect())
        }
    }

    // The same form without case.
    pub fn loose(text: &str) -> String {
        Self::exact(text).to_lowercase()
    }

    pub fn name_of(path: &str) -> &str {
        path.rsplit_once('/').map_or(path, |(_, name)| name)
    }

    // Empty for a file in the repo root.
    pub fn folder_of(path: &str) -> &str {
        path.rsplit_once('/').map_or("", |(folder, _)| folder)
    }

    // The name of a note without `.md`, and of another file as it is.
    pub fn title(path: &str) -> &str {
        Self::without_md(Self::name_of(path))
    }

    pub fn is_note(path: &str) -> bool {
        let end = path.len().saturating_sub(3);
        path.get(end..)
            .is_some_and(|end| end.eq_ignore_ascii_case(".md"))
            || path.to_ascii_lowercase().ends_with(".markdown")
    }

    // An HTML artifact.
    pub fn is_page(path: &str) -> bool {
        path.rsplit_once('.').is_some_and(|(_, end)| {
            end.eq_ignore_ascii_case("html") || end.eq_ignore_ascii_case("htm")
        })
    }

    // The path without `.md`.
    pub fn without_md(path: &str) -> &str {
        let end = path.len().saturating_sub(3);
        match path.get(end..) {
            Some(extension) if extension.eq_ignore_ascii_case(".md") => &path[..end],
            _ => path,
        }
    }

    pub fn insert(&mut self, path: String) {
        self.insert_at(path, 0);
    }

    // As `insert`, with the time the file changed. A known path takes the new time.
    pub fn insert_at(&mut self, path: String, modified_ms: i64) {
        let name = Self::loose(Self::name_of(&path));
        if self.paths.insert(path.clone(), modified_ms).is_none() {
            self.names.entry(name).or_default().push(path);
        }
    }

    pub fn modified_ms(&self, path: &str) -> i64 {
        self.paths.get(path).copied().unwrap_or(0)
    }

    // Takes out `path` and everything below it, and gives what it took.
    pub fn remove(&mut self, path: &str) -> Vec<String> {
        let gone = self.within(path);
        for path in &gone {
            self.paths.remove(path);
            let name = Self::loose(Self::name_of(path));
            if let Some(paths) = self.names.get_mut(&name) {
                paths.retain(|known| known != path);
                if paths.is_empty() {
                    self.names.remove(&name);
                }
            }
        }
        gone
    }

    // `path` itself, when it is a file, and every file below it.
    pub fn within(&self, path: &str) -> Vec<String> {
        let below = format!("{path}/");
        let own = self.paths.get_key_value(path);
        let mut found: Vec<String> = own.map(|(path, _)| path.clone()).into_iter().collect();
        found.extend(
            self.paths
                .range(below.clone()..)
                .map(|(known, _)| known)
                .take_while(|known| known.starts_with(&below))
                .cloned(),
        );
        found
    }

    pub fn contains(&self, path: &str) -> bool {
        self.paths.contains_key(path)
    }

    // The files with this name, in any case.
    pub fn named(&self, name: &str) -> &[String] {
        self.names
            .get(&Self::loose(name))
            .map_or(&[], Vec::as_slice)
    }

    pub fn paths(&self) -> impl Iterator<Item = &str> {
        self.paths.keys().map(String::as_str)
    }
}
