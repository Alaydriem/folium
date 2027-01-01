use std::collections::BTreeMap;
use std::path::Path;

use common::structs::RepoPath;
use walkdir::{DirEntry, WalkDir};

use super::{AtomicFile, SetAside, Stamp};

// The entries of one repo as Folium last saw them, by path relative to the root.
#[derive(Debug, Default)]
pub struct Snapshot(BTreeMap<String, Stamp>);

impl Snapshot {
    pub fn take(root: &Path) -> Self {
        let mut snapshot = Self::default();
        snapshot.add_below(root, root);
        snapshot
    }

    pub fn stamp(&self, path: &RepoPath) -> Option<&Stamp> {
        self.0.get(path.as_str())
    }

    pub fn paths(&self) -> impl Iterator<Item = &str> {
        self.0.keys().map(String::as_str)
    }

    pub fn stamps(&self) -> impl Iterator<Item = (&str, &Stamp)> {
        self.0.iter().map(|(path, stamp)| (path.as_str(), stamp))
    }

    // The paths that are new, gone or different in `newer`.
    pub fn changed(&self, newer: &Self) -> Vec<String> {
        let mut paths: Vec<String> = newer
            .0
            .iter()
            .filter(|(path, stamp)| self.0.get(*path) != Some(*stamp))
            .map(|(path, _)| path.clone())
            .collect();
        paths.extend(
            self.0
                .keys()
                .filter(|path| !newer.0.contains_key(*path))
                .cloned(),
        );
        paths.sort();
        paths
    }

    // What is on disk at `path`, below it and in the folders above it.
    pub fn of(root: &Path, path: &RepoPath) -> Self {
        let mut part = Self::default();
        part.add_below(root, &path.to_path(root));

        let mut folder = path.parent();
        while let Some(parent) = folder {
            if let Ok(metadata) = parent.to_path(root).metadata() {
                part.0
                    .insert(parent.as_str().to_string(), Stamp::of(&metadata));
            }
            folder = parent.parent();
        }
        part
    }

    // Takes in what Folium itself wrote, so it does not count as a change.
    pub fn absorb(&mut self, part: Self) {
        self.0.extend(part.0);
    }

    pub fn forget(&mut self, path: &RepoPath) {
        let below = format!("{path}/");
        self.0
            .retain(|known, _| known != path.as_str() && !known.starts_with(&below));
    }

    fn add_below(&mut self, root: &Path, start: &Path) {
        let entries = WalkDir::new(start)
            .into_iter()
            .filter_entry(Self::is_watched)
            .filter_map(Result::ok);
        for entry in entries {
            let Ok(relative) = entry.path().strip_prefix(root) else {
                continue;
            };
            if relative.as_os_str().is_empty() || entry.path_is_symlink() {
                continue;
            }
            if let Ok(metadata) = entry.metadata() {
                let path = relative.to_string_lossy().replace('\\', "/");
                self.0.insert(path, Stamp::of(&metadata));
            }
        }
    }

    fn is_watched(entry: &DirEntry) -> bool {
        let name = entry.file_name().to_string_lossy();
        entry.depth() == 0
            || !(name.eq_ignore_ascii_case(".git")
                || name.starts_with(AtomicFile::TEMP_PREFIX)
                || name.starts_with(SetAside::PREFIX))
    }
}
