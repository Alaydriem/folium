use std::collections::BTreeMap;

use common::structs::{DeletionQuestion, FolderCount, HiddenGroup};
use serde::{Deserialize, Serialize};

// A question that waits for an answer, with exactly the files that it is about.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct OpenQuestion {
    pub paths: Vec<String>,
    pub question: DeletionQuestion,
}

impl OpenQuestion {
    // `pending` maps each file to whether it is still on disk.
    pub fn new(incoming: bool, pending: &BTreeMap<String, bool>, hidden: &[HiddenGroup]) -> Self {
        let mut folders: BTreeMap<&str, u32> = BTreeMap::new();
        for path in pending.keys() {
            let folder = path.rsplit_once('/').map_or("", |(folder, _)| folder);
            *folders.entry(folder).or_default() += 1;
        }
        // The rule that hides the folder of these files, or a folder they may have moved to.
        let rule = hidden
            .iter()
            .filter(|group| {
                folders.keys().any(|folder| {
                    group.folder == *folder
                        || (!folder.is_empty() && group.folder.ends_with(&format!("/{folder}")))
                })
            })
            .max_by_key(|group| group.files)
            .map(|group| group.rule.clone());
        Self {
            paths: pending.keys().cloned().collect(),
            question: DeletionQuestion {
                incoming,
                count: pending.len() as u32,
                still_on_disk: pending.values().filter(|there| **there).count() as u32,
                folders: folders
                    .into_iter()
                    .map(|(folder, count)| FolderCount {
                        folder: folder.to_string(),
                        count,
                    })
                    .collect(),
                rule,
            },
        }
    }
}
