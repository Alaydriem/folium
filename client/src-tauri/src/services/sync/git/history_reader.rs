use common::errors::SyncError;
use common::structs::sync::backend::{ChangeContents, VersionContents};
use common::structs::{FileChange, HistoryEntry, HistoryFile, RepoPath, VersionPlace};
use git2::{
    Commit, Delta, Diff, DiffFindOptions, FileMode, Oid, Repository, Sort, Tree, TreeEntry,
};

use super::committer::Committer;
use super::failure::Failure;
use super::repo_probe::RepoProbe;
use super::sync_lines::SyncLines;
use super::workdir::Workdir;
use crate::services::links::FileSet;

// The text of one file, or why it cannot be given. None for one over the limit.
type FileText = Result<Option<Vec<u8>>, SyncError>;

// Past versions of the branch.
pub(crate) struct HistoryReader;

impl HistoryReader {
    // How many files of each sync have their lines counted.
    const COUNTED: usize = 5;

    pub fn list(repo: &Repository, limit: usize) -> Result<Vec<HistoryEntry>, SyncError> {
        let Some(head) = RepoProbe::head_commit(repo)? else {
            return Ok(Vec::new());
        };
        let mut walk = repo.revwalk().map_err(Failure::git)?;
        walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
            .map_err(Failure::git)?;
        walk.push(head.id()).map_err(Failure::git)?;
        let mut lines = SyncLines::new(repo);
        walk.take(limit)
            .map(|id| {
                let commit = repo
                    .find_commit(id.map_err(Failure::git)?)
                    .map_err(Failure::git)?;
                Self::entry(repo, &commit, &mut lines)
            })
            .collect()
    }

    pub fn file_at(repo: &Repository, id: &str, path: &RepoPath) -> Result<Vec<u8>, SyncError> {
        let found = Self::files_at(repo, id, &[path], u64::MAX)?.pop();
        // With no limit no file is left out.
        found
            .ok_or(SyncError::NotFound)??
            .ok_or(SyncError::NotFound)
    }

    // The texts of several files of one commit, in their order, with one checkout for all of
    // them. Each file fails alone. Only the text of a normal
    // file is given: a link that a checkout made would be followed by the read of it.
    pub fn files_at(
        repo: &Repository,
        id: &str,
        paths: &[&RepoPath],
        limit: u64,
    ) -> Result<Vec<FileText>, SyncError> {
        let tree = Self::tree(repo, id)?;
        let mut found = Vec::with_capacity(paths.len());
        // The places of the files that a checkout gives.
        let mut checked_out = Vec::new();
        let mut names = Vec::new();
        for path in paths {
            let text = Self::normal_entry(&tree, path).and_then(|entry| {
                if Self::size(repo, entry.id())? > limit {
                    return Ok(None);
                }
                // A checkout matches names without their case where the notebook does, so it
                // could give the other file. The blob is then taken as git holds it.
                if Self::has_twin(repo, &tree, path)? {
                    return Self::content(repo, entry.id()).map(Some);
                }
                // Such a name would stop the checkout of all the others.
                if Workdir::bad_name(path.as_str()) {
                    return Err(SyncError::NotFound);
                }
                checked_out.push(found.len());
                names.push(path.as_str().to_string());
                Ok(None)
            });
            found.push(text);
        }
        let workdir = Workdir::new(repo)?;
        match workdir.smudged(&tree, &names) {
            Ok(texts) => {
                for (at, text) in checked_out.into_iter().zip(texts) {
                    found[at] = Ok(Some(text));
                }
            }
            // A name that this system cannot write stops them all, so each is tried alone.
            Err(_) => {
                for (at, name) in checked_out.into_iter().zip(names) {
                    found[at] = workdir.smudged(&tree, &[name]).map(|mut texts| texts.pop());
                }
            }
        }
        Ok(found)
    }

    pub fn blob_size_at(repo: &Repository, id: &str, path: &RepoPath) -> Result<u64, SyncError> {
        let entry = Self::normal_entry(&Self::tree(repo, id)?, path)?;
        Self::size(repo, entry.id())
    }

    pub fn blob_at(
        repo: &Repository,
        id: &str,
        path: &RepoPath,
        limit: u64,
    ) -> Result<Option<Vec<u8>>, SyncError> {
        let entry = Self::normal_entry(&Self::tree(repo, id)?, path)?;
        if Self::size(repo, entry.id())? > limit {
            return Ok(None);
        }
        Self::content(repo, entry.id()).map(Some)
    }

    fn tree<'r>(repo: &'r Repository, id: &str) -> Result<Tree<'r>, SyncError> {
        Self::commit(repo, id)?.tree().map_err(Failure::git)
    }

    // The entry of a normal or an executable file. A link, a submodule and a folder are not
    // there, as a path that the tree does not hold.
    fn normal_entry(tree: &Tree<'_>, path: &RepoPath) -> Result<TreeEntry<'static>, SyncError> {
        let entry = tree
            .get_path(std::path::Path::new(path.as_str()))
            .map_err(|_| SyncError::NotFound)?;
        let normal = [
            i32::from(FileMode::Blob),
            i32::from(FileMode::BlobExecutable),
        ];
        if !normal.contains(&entry.filemode()) {
            return Err(SyncError::NotFound);
        }
        Ok(entry)
    }

    // Whether the tree holds another name, on the way or at the end, that a file system may take
    // for the same one.
    fn has_twin(repo: &Repository, tree: &Tree<'_>, path: &RepoPath) -> Result<bool, SyncError> {
        let mut folder = tree.clone();
        let mut parts = path.as_str().split('/').peekable();
        while let Some(part) = parts.next() {
            let key = Workdir::name_key(part);
            let twin = folder.iter().any(|entry| {
                let name = String::from_utf8_lossy(entry.name_bytes());
                name != part && Workdir::name_key(&name) == key
            });
            if twin {
                return Ok(true);
            }
            if parts.peek().is_some() {
                let id = folder.get_name(part).ok_or(SyncError::NotFound)?.id();
                folder = repo.find_tree(id).map_err(Failure::git)?;
            }
        }
        Ok(false)
    }

    // The header gives the size without the content.
    fn size(repo: &Repository, id: Oid) -> Result<u64, SyncError> {
        let (size, _) = repo
            .odb()
            .and_then(|odb| odb.read_header(id))
            .map_err(Failure::git)?;
        Ok(size as u64)
    }

    fn content(repo: &Repository, id: Oid) -> Result<Vec<u8>, SyncError> {
        let blob = repo.find_blob(id).map_err(Failure::git)?;
        Ok(blob.content().to_vec())
    }

    // The blobs as git has them, so nothing is written.
    pub fn change(
        repo: &Repository,
        id: &str,
        path: &RepoPath,
    ) -> Result<ChangeContents, SyncError> {
        let commit = Self::commit(repo, id)?;
        let diff = Self::diff(repo, &commit)?;
        let wanted = Some(std::path::Path::new(path.as_str()));
        let delta = diff
            .deltas()
            .find(|delta| delta.status() != Delta::Deleted && delta.new_file().path() == wanted)
            .ok_or(SyncError::NotFound)?;
        let added = delta.status() == Delta::Added;
        let before = match commit.parent(0) {
            Ok(parent) if !added => delta.old_file().path().map(|old| VersionPlace {
                id: parent.id().to_string(),
                path: Self::text(old),
            }),
            _ => None,
        };
        let note = if FileSet::is_note(path.as_str()) && (added || before.is_some()) {
            Some(VersionContents {
                before: (!added)
                    .then(|| Self::content(repo, delta.old_file().id()))
                    .transpose()?,
                after: Self::content(repo, delta.new_file().id())?,
            })
        } else {
            None
        };
        Ok(ChangeContents { before, note })
    }

    fn commit<'r>(repo: &'r Repository, id: &str) -> Result<Commit<'r>, SyncError> {
        Oid::from_str(id)
            .and_then(|id| repo.find_commit(id))
            .map_err(|_| SyncError::NotFound)
    }

    // What the commit changed against its first parent, with renames found.
    fn diff<'r>(repo: &'r Repository, commit: &Commit<'r>) -> Result<Diff<'r>, SyncError> {
        let tree = commit.tree().map_err(Failure::git)?;
        let before = match commit.parent(0) {
            Ok(parent) => Some(parent.tree().map_err(Failure::git)?),
            Err(_) => None,
        };
        let mut diff = repo
            .diff_tree_to_tree(before.as_ref(), Some(&tree), None)
            .map_err(Failure::git)?;
        diff.find_similar(Some(DiffFindOptions::new().renames(true)))
            .map_err(Failure::git)?;
        Ok(diff)
    }

    fn text(path: &std::path::Path) -> String {
        path.to_string_lossy().replace('\\', "/")
    }

    fn entry(
        repo: &Repository,
        commit: &Commit<'_>,
        lines: &mut SyncLines<'_>,
    ) -> Result<HistoryEntry, SyncError> {
        let diff = Self::diff(repo, commit)?;
        let files = diff
            .deltas()
            .enumerate()
            .filter_map(|(at, delta)| {
                let change = match delta.status() {
                    Delta::Added => FileChange::Added,
                    Delta::Deleted => FileChange::Deleted,
                    Delta::Renamed => FileChange::Renamed,
                    _ => FileChange::Modified,
                };
                let path = delta
                    .new_file()
                    .path()
                    .or_else(|| delta.old_file().path())?;
                let path = Self::text(path);
                let from = (change == FileChange::Renamed)
                    .then(|| delta.old_file().path().map(Self::text))
                    .flatten();
                let changed = matches!(change, FileChange::Modified | FileChange::Renamed);
                let counted = at < Self::COUNTED && changed && FileSet::is_note(&path);
                // The same content under a new name shows by the ids, so nothing is read and no
                // such file is left out.
                let same =
                    change == FileChange::Renamed && delta.old_file().id() == delta.new_file().id();
                let lines = if same {
                    Some(0)
                } else {
                    // For a renamed file 0 says that only the name changed, and a change of
                    // blank lines or line ends counts as 0 too.
                    counted
                        .then(|| lines.between(delta.old_file().id(), delta.new_file().id()))
                        .flatten()
                        .filter(|count| *count > 0 || change != FileChange::Renamed)
                };
                Some(HistoryFile {
                    path,
                    change,
                    from,
                    lines,
                })
            })
            .collect();
        Ok(HistoryEntry {
            id: commit.id().to_string(),
            at_ms: commit.time().seconds().max(0) as u64 * 1000,
            device: Committer::device_of(commit),
            message: commit.summary().unwrap_or_default().to_string(),
            files,
        })
    }
}
