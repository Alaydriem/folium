use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io;
use std::path::PathBuf;

use common::structs::RepoPath;
use git2::Repository;

use crate::services::files::{AtomicFile, DiskState, OpenRepo, PathGuard};
use std::sync::Arc;

// Adds exceptions to the repo's own `.gitignore` files, so hidden files can be in the repo again.
// No other ignore file is written.
pub(crate) struct IgnoreException {
    repo_id: String,
    root: PathBuf,
    disk: Arc<DiskState>,
}

impl IgnoreException {
    const FILE: &'static str = ".gitignore";

    pub fn new(repo_id: String, root: PathBuf, disk: Arc<DiskState>) -> Self {
        Self {
            repo_id,
            root,
            disk,
        }
    }

    // `names` maps a folder, empty for the root, to patterns for files in it. Gives the ignore
    // files that changed.
    pub fn add(&self, names: &BTreeMap<String, Vec<String>>) -> Result<Vec<String>, anyhow::Error> {
        if names.is_empty() {
            return Ok(Vec::new());
        }
        let repo = Repository::open(&self.root)?;
        let mut lines = Vec::new();
        let mut seen = HashSet::new();
        for (folder, patterns) in names {
            let ends = folder
                .match_indices('/')
                .map(|(end, _)| end)
                .chain((!folder.is_empty()).then_some(folder.len()));
            // A file in a hidden folder is seen only when every folder above it is.
            for end in ends {
                let parent = &folder[..end];
                if repo.is_path_ignored(format!("{parent}/"))? {
                    let parent = Self::escape(parent);
                    lines.push(format!("!/{parent}/"));
                    lines.push(format!("/{parent}/*"));
                }
            }
            let prefix = if folder.is_empty() {
                String::new()
            } else {
                format!("{}/", Self::escape(folder))
            };
            lines.extend(patterns.iter().map(|p| format!("!/{prefix}{p}")));
        }
        lines.retain(|line| seen.insert(line.clone()));
        self.append(&RepoPath::new(Self::FILE)?, &lines)?;
        Ok(vec![Self::FILE.to_string()])
    }

    // A name as a pattern that matches only itself.
    pub fn escape(name: &str) -> String {
        let mut escaped = String::with_capacity(name.len());
        for character in name.chars() {
            if matches!(character, '\\' | '*' | '?' | '[') {
                escaped.push('\\');
            }
            escaped.push(character);
        }
        if escaped.ends_with(' ') {
            escaped.insert(escaped.len() - 1, '\\');
        }
        escaped
    }

    // Keeps the line ends that the file has.
    fn append(&self, file: &RepoPath, lines: &[String]) -> Result<(), anyhow::Error> {
        let open = OpenRepo::new(
            self.repo_id.clone(),
            PathGuard::new(self.root.clone())?,
            self.disk.clone(),
        );
        let target = open.guard.entry(file)?;
        let mut bytes = match fs::read(&target) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(e.into()),
        };
        let end: &[u8] = if bytes.windows(2).any(|pair| pair == b"\r\n") {
            b"\r\n"
        } else {
            b"\n"
        };
        if !bytes.is_empty() && !bytes.ends_with(b"\n") {
            bytes.extend_from_slice(end);
        }
        for line in lines {
            bytes.extend_from_slice(line.as_bytes());
            bytes.extend_from_slice(end);
        }
        open.writing(&[file], || AtomicFile::write(&target, &bytes))
    }
}
