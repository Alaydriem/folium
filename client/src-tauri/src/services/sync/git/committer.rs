use std::collections::HashSet;
use std::path::Path;

use common::errors::SyncError;
use common::structs::sync::backend::Author;
use git2::{Commit, ConfigLevel, Delta, DiffFindOptions, Repository, Signature};

use super::failure::Failure;
use super::outside_lines::OutsideLines;
use super::repo_probe::RepoProbe;
use super::scan_snapshot::ScanSnapshot;
use super::tree_entries::TreeEntries;
use super::tree_writer::TreeWriter;
use super::workdir::Workdir;

const DEVICE_LINE: &str = "Folium-Device:";

// Makes one commit of what a scan saw, and reads the device line back out of commits.
pub(crate) struct Committer;

impl Committer {
    pub fn commit(
        repo: &Repository,
        snapshot: &ScanSnapshot,
        message: &str,
        device: &str,
        outside: &[String],
        author: Option<&Author>,
    ) -> Result<Option<String>, SyncError> {
        let workdir = Workdir::new(repo)?;
        let mut index = repo.index().map_err(Failure::git)?;
        index.read(false).map_err(Failure::git)?;
        let parent = RepoProbe::head_commit(repo)?;
        let parent_tree = match &parent {
            Some(commit) => Some(commit.tree().map_err(Failure::git)?),
            None => None,
        };
        // The new tree is the last commit plus what the scan saw, and nothing else: a file that
        // the index lost or never held stays as it was.
        let mut files = match &parent_tree {
            Some(tree) => TreeEntries::list(tree)?,
            None => Default::default(),
        };
        let result = &snapshot.result;
        let changed = result
            .added
            .iter()
            .chain(&result.modified)
            .chain(result.renamed.iter().map(|r| &r.to));
        for path in changed {
            if workdir.exists(path.as_str()) {
                index
                    .add_path(Path::new(path.as_str()))
                    .map_err(Failure::git)?;
                let entry = index
                    .get_path(Path::new(path.as_str()), 0)
                    .ok_or_else(|| SyncError::Git(format!("{path} was not staged")))?;
                files.insert(path.as_str().to_string(), (entry.mode, entry.id));
            }
        }
        let gone = result
            .deleted
            .iter()
            .map(|d| d.path.as_str())
            .chain(result.renamed.iter().map(|r| r.from.as_str()));
        for path in gone {
            // On a system that ignores case, a change of case leaves the old name "there".
            if !workdir.listed_exactly(path) {
                index.remove_path(Path::new(path)).map_err(Failure::git)?;
                files.remove(path);
            }
        }
        for path in &snapshot.untracked {
            files.remove(path);
        }
        for path in &snapshot.ghosts {
            if !workdir.exists(path) {
                index.remove_path(Path::new(path)).map_err(Failure::git)?;
            }
        }

        let listed: Vec<(&str, u32, git2::Oid)> = files
            .iter()
            .map(|(path, (mode, id))| (path.as_str(), *mode, *id))
            .collect();
        let tree_id = TreeWriter::write(repo, &listed)?;
        let tree = repo.find_tree(tree_id).map_err(Failure::git)?;
        let mut diff = repo
            .diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), None)
            .map_err(Failure::git)?;
        diff.find_similar(Some(DiffFindOptions::new().renames(true)))
            .map_err(Failure::git)?;
        let files = diff.deltas().len();
        if files == 0 {
            index.write().map_err(Failure::git)?;
            return Ok(None);
        }

        let signature = Self::signature(repo, author)?;
        let count = if files == 1 {
            "1 file".to_string()
        } else {
            format!("{files} files")
        };
        let subject = message
            .replace("{files}", &count)
            .replace("{device}", device);
        let outside: HashSet<&str> = outside.iter().map(String::as_str).collect();
        let named: Vec<&str> = diff
            .deltas()
            .filter(|delta| delta.status() != Delta::Deleted)
            .filter_map(|delta| delta.new_file().path()?.to_str())
            .filter(|path| outside.contains(path))
            .collect();
        let message = format!(
            "{subject}\n\n{}{}\n",
            Self::device_line(device),
            OutsideLines::write(&named)
        );
        // The index first: if another program holds it, nothing has happened yet.
        index.write().map_err(Failure::git)?;
        let parents: Vec<&Commit<'_>> = parent.iter().collect();
        let id = repo
            .commit(
                Some("HEAD"),
                &signature,
                &signature,
                &message,
                &tree,
                &parents,
            )
            .map_err(Failure::git)?;
        Ok(Some(id.to_string()))
    }

    pub fn signature(
        repo: &Repository,
        author: Option<&Author>,
    ) -> Result<Signature<'static>, SyncError> {
        if let Some(author) = author
            && !Self::has_own_author(repo)
        {
            return Signature::now(&author.name, &author.email).map_err(Failure::git);
        }
        repo.signature()
            .map(|signature| signature.to_owned())
            .map_err(|_| SyncError::AuthorMissing)
    }

    // A name and email in the config of this one repo were set for it on purpose.
    fn has_own_author(repo: &Repository) -> bool {
        repo.config()
            .and_then(|config| config.open_level(ConfigLevel::Local))
            .is_ok_and(|own| {
                own.get_entry("user.name").is_ok() && own.get_entry("user.email").is_ok()
            })
    }

    pub fn device_line(device: &str) -> String {
        // One line, whatever the name holds.
        let name: String = device.chars().filter(|c| !c.is_control()).collect();
        format!("{DEVICE_LINE} {name}")
    }

    pub fn is_device_line(line: &str) -> bool {
        line.starts_with(DEVICE_LINE)
    }

    pub fn device_of(commit: &Commit<'_>) -> Option<String> {
        commit
            .message()?
            .lines()
            .rev()
            .find_map(|line| line.strip_prefix(DEVICE_LINE))
            .map(|name| name.trim().to_string())
            .filter(|name| !name.is_empty())
    }
}
