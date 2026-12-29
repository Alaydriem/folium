use std::fs;
use std::path::Path;

use common::structs::{NotebookPlace, RepoPath};

// Finds the folder of a new notebook from its name.
pub(crate) struct PlaceFinder;

impl PlaceFinder {
    const OTHER_NAME: &'static str = "Notes";
    // Leaves room for a number in the longest name that a file system takes.
    const LONGEST: usize = 200;

    // The name without what a folder cannot have. The notebook keeps its own name.
    pub fn folder_name(name: &str) -> Result<String, anyhow::Error> {
        if name.trim().is_empty() {
            anyhow::bail!("A notebook needs a name.");
        }
        let refused = |c: char| {
            c.is_control() || matches!(c, '/' | '\\' | ':' | '?' | '*' | '<' | '>' | '|' | '"')
        };
        let mut folder = String::new();
        for c in name.chars().filter(|c| !refused(*c)) {
            if folder.len() + c.len_utf8() > Self::LONGEST {
                break;
            }
            folder.push(c);
        }
        // A dot at the start hides a folder on some systems.
        let folder = folder.trim_matches(|c: char| c == ' ' || c == '.');
        let usable = RepoPath::new(folder)
            .and_then(|path| path.check_portable())
            .is_ok();
        Ok(match usable {
            true => folder.to_string(),
            false => Self::OTHER_NAME.to_string(),
        })
    }

    // A folder of the parent with no file in it, with a number when the name is taken.
    pub fn find(parent: &Path, name: &str) -> Result<NotebookPlace, anyhow::Error> {
        let folder = Self::folder_name(name)?;
        let mut chosen = folder.clone();
        let mut number = 1;
        while !Self::is_free(&parent.join(&chosen)) {
            number += 1;
            chosen = format!("{folder} {number}");
        }
        let above = parent
            .file_name()
            .map_or_else(|| parent.to_string_lossy(), |name| name.to_string_lossy());
        Ok(NotebookPlace {
            root: parent.join(&chosen).to_string_lossy().into_owned(),
            shown: format!("{above} / {chosen}"),
        })
    }

    // Nothing is there, or an empty folder.
    pub fn is_free(path: &Path) -> bool {
        match fs::read_dir(path) {
            Ok(mut entries) => entries.next().is_none(),
            Err(_) => !path.exists(),
        }
    }
}
