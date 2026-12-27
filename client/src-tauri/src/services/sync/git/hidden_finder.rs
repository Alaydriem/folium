use std::collections::BTreeMap;

use common::errors::SyncError;
use common::structs::HiddenGroup;
use git2::{Repository, Status, StatusOptions};

use super::failure::Failure;
use super::ignore_rules::IgnoreRules;

// Notes and pages that an ignore rule keeps out of the repo, grouped by folder and rule.
pub(crate) struct HiddenFinder;

impl HiddenFinder {
    pub fn find(repo: &Repository) -> Result<Vec<HiddenGroup>, SyncError> {
        let root = repo.workdir().ok_or(SyncError::NotARepo)?;
        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .include_ignored(true)
            .recurse_ignored_dirs(true)
            .exclude_submodules(true);
        let statuses = repo.statuses(Some(&mut options)).map_err(Failure::git)?;
        let mut rules = IgnoreRules::new(repo)?;
        let mut groups: BTreeMap<(String, String, u32), HiddenGroup> = BTreeMap::new();
        for entry in statuses.iter() {
            let Some(path) = entry.path() else {
                continue;
            };
            let note = path.rsplit_once('.').is_some_and(|(_, extension)| {
                ["md", "html", "htm"]
                    .iter()
                    .any(|known| extension.eq_ignore_ascii_case(known))
            });
            if !note || !entry.status().contains(Status::IGNORED) {
                continue;
            }
            let Some(rule) = rules.rule_for(path) else {
                continue;
            };
            let folder = path.rsplit_once('/').map_or("", |(folder, _)| folder);
            let size = std::fs::metadata(root.join(path)).map_or(0, |m| m.len());
            let group = groups
                .entry((folder.to_string(), rule.file.clone(), rule.line))
                .or_insert_with(|| HiddenGroup {
                    folder: folder.to_string(),
                    files: 0,
                    size: 0,
                    rule,
                });
            group.files += 1;
            group.size += size;
        }
        Ok(groups.into_values().collect())
    }
}
