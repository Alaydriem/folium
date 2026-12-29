use std::fs;
use std::path::{Component, Path, PathBuf};

use common::structs::RepoPath;

// Keeps each path inside its repo when a symbolic link or a junction is on the way.
pub struct PathGuard {
    root: PathBuf,
    // The root with every link resolved.
    real_root: PathBuf,
}

impl PathGuard {
    pub fn new(root: PathBuf) -> Result<Self, anyhow::Error> {
        if !root.is_dir() {
            anyhow::bail!("the notebook folder is not there");
        }
        let real_root = fs::canonicalize(&root)?;
        Ok(Self { root, real_root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    // The place of the entry itself. It need not exist.
    pub fn entry(&self, path: &RepoPath) -> Result<PathBuf, anyhow::Error> {
        let full = path.to_path(&self.root);
        let there = full
            .ancestors()
            .find(|candidate| candidate.symlink_metadata().is_ok())
            .unwrap_or(&self.root);
        self.inside(there)?;
        Ok(full)
    }

    // The file to read or write: a link to a file in the repo gives that file.
    pub fn target(&self, path: &RepoPath) -> Result<PathBuf, anyhow::Error> {
        let full = self.entry(path)?;
        match full.symlink_metadata() {
            Ok(metadata) if metadata.is_symlink() => self.inside(&full),
            _ => Ok(full),
        }
    }

    // The resolved place of something that exists, when it is in the repo and not in its `.git`.
    pub fn inside(&self, path: &Path) -> Result<PathBuf, anyhow::Error> {
        let real = fs::canonicalize(path)
            .map_err(|e| anyhow::anyhow!("the path leads through a broken link: {e}"))?;
        let Ok(relative) = real.strip_prefix(&self.real_root) else {
            anyhow::bail!("the path leads out of the notebook");
        };
        let in_git = relative.components().any(
            |part| matches!(part, Component::Normal(name) if name.eq_ignore_ascii_case(".git")),
        );
        if in_git {
            anyhow::bail!("the path leads into the git folder");
        }
        Ok(real)
    }
}
