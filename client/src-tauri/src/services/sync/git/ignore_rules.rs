use std::collections::HashMap;
use std::path::{Path, PathBuf};

use common::errors::SyncError;
use common::structs::IgnoreRule;
use git2::Repository;

use super::failure::Failure;
use super::ignore_pattern::IgnorePattern;

// Says which line of which file hides a path. libgit2 says only that it is hidden.
pub(crate) struct IgnoreRules {
    root: PathBuf,
    ignore_case: bool,
    // The repo's own exclude file, then the global one, each with the name shown for it.
    outer: Vec<(String, Vec<IgnorePattern>)>,
    folders: HashMap<String, Vec<IgnorePattern>>,
}

impl IgnoreRules {
    pub fn new(repo: &Repository) -> Result<Self, SyncError> {
        let root = repo.workdir().ok_or(SyncError::NotARepo)?.to_path_buf();
        let config = repo.config().map_err(Failure::git)?;
        let ignore_case = config.get_bool("core.ignorecase").unwrap_or(false);
        let global = config.get_path("core.excludesfile").ok().or_else(|| {
            let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"))?;
            Some(PathBuf::from(home).join(".config/git/ignore"))
        });
        let mut outer = vec![(
            ".git/info/exclude".to_string(),
            Self::load(&repo.path().join("info/exclude"), ignore_case),
        )];
        if let Some(global) = global {
            let shown = global.to_string_lossy().replace('\\', "/");
            outer.push((shown, Self::load(&global, ignore_case)));
        }
        Ok(Self {
            root,
            ignore_case,
            outer,
            folders: HashMap::new(),
        })
    }

    // git does not look inside a hidden folder, so the first hidden part of the path decides.
    pub fn rule_for(&mut self, path: &str) -> Option<IgnoreRule> {
        let ends: Vec<usize> = path
            .match_indices('/')
            .map(|(end, _)| end)
            .chain([path.len()])
            .collect();
        ends.into_iter().find_map(|end| {
            self.decides(&path[..end], end < path.len())
                .filter(|(negated, _)| !negated)
                .map(|(_, rule)| rule)
        })
    }

    // The last matching line of the nearest ignore file, with whether it is an exception.
    fn decides(&mut self, path: &str, is_folder: bool) -> Option<(bool, IgnoreRule)> {
        let mut folder = path.rsplit_once('/').map_or("", |(folder, _)| folder);
        loop {
            let prefix = if folder.is_empty() {
                String::new()
            } else {
                format!("{folder}/")
            };
            if !self.folders.contains_key(folder) {
                let file = self.root.join(folder).join(".gitignore");
                let patterns = Self::load(&file, self.ignore_case);
                self.folders.insert(folder.to_string(), patterns);
            }
            let found = Self::last_match(
                &self.folders[folder],
                &format!("{prefix}.gitignore"),
                &path[prefix.len()..],
                is_folder,
                self.ignore_case,
            );
            if found.is_some() {
                return found;
            }
            if folder.is_empty() {
                break;
            }
            folder = folder.rsplit_once('/').map_or("", |(parent, _)| parent);
        }
        self.outer.iter().find_map(|(shown, patterns)| {
            Self::last_match(patterns, shown, path, is_folder, self.ignore_case)
        })
    }

    fn last_match(
        patterns: &[IgnorePattern],
        file: &str,
        path: &str,
        is_folder: bool,
        ignore_case: bool,
    ) -> Option<(bool, IgnoreRule)> {
        patterns
            .iter()
            .rev()
            .find(|p| p.matches(path, is_folder, ignore_case))
            .map(|p| {
                let rule = IgnoreRule {
                    file: file.to_string(),
                    line: p.line,
                    pattern: p.text.clone(),
                };
                (p.negated, rule)
            })
    }

    fn load(file: &Path, ignore_case: bool) -> Vec<IgnorePattern> {
        let Ok(text) = std::fs::read_to_string(file) else {
            return Vec::new();
        };
        text.trim_start_matches('\u{feff}')
            .lines()
            .zip(1u32..)
            .filter_map(|(line, number)| IgnorePattern::parse(number, line, ignore_case))
            .collect()
    }
}
