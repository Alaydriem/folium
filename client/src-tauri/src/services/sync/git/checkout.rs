use std::collections::HashSet;
use std::path::{Path, PathBuf};

use common::errors::SyncError;
use common::structs::sync::backend::{MergeReport, SkipReason, SkippedFile};
use common::structs::{Conflict, ConflictSide, RepoPath};
use git2::{Oid, Repository, Tree};
use tauri_plugin_curia::curia;
use walkdir::WalkDir;

use super::checkout_entry::CheckoutEntry;
use super::checkout_journal::CheckoutJournal;
use super::conflict_namer::ConflictNamer;
use super::content_check::ContentCheck;
use super::failure::Failure;
use super::outside_reader::OutsideReader;
use super::repo_probe::RepoProbe;
use super::tree_entries::TreeEntries;
use super::workdir::Workdir;
use crate::services::files::{AtomicFile, SetAside, SourceText, TextMerge, TextMerger};

// Brings the index and the work tree to a commit that the branch already points at. A file is
// replaced only while it still holds what the commit before held.
pub(crate) struct Checkout<'r> {
    repo: &'r Repository,
    workdir: Workdir<'r>,
    check: ContentCheck<'r>,
}

impl<'r> Checkout<'r> {
    pub fn new(repo: &'r Repository) -> Result<Self, SyncError> {
        Ok(Self {
            repo,
            workdir: Workdir::new(repo)?,
            check: ContentCheck::new(repo)?,
        })
    }

    // Finishes a checkout that stopped part way. Without this, the files that were not yet
    // written would look like edits that undo the incoming change. Returns the entries that
    // still cannot be written; they are neither edits nor deletions.
    pub fn recover(&self, report: &mut MergeReport) -> Result<Vec<CheckoutEntry>, SyncError> {
        let Some(mut journal) = CheckoutJournal::load(self.repo)? else {
            return Ok(Vec::new());
        };
        if let Some(busy) = RepoProbe::busy(self.repo)? {
            return Err(SyncError::Busy(busy));
        }
        let to = Oid::from_str(&journal.to).map_err(Failure::git)?;
        // On another branch the merge waits, as long as its own branch still holds it.
        let current = RepoProbe::branch(self.repo)?;
        if !journal.branch.is_empty() && current.as_deref() != Some(journal.branch.as_str()) {
            let name = format!("refs/heads/{}", journal.branch);
            let held = match self.repo.refname_to_id(&name) {
                Ok(tip) => self.reaches(tip, to)?,
                Err(_) => false,
            };
            if !held {
                CheckoutJournal::remove(self.repo)?;
            }
            return Ok(Vec::new());
        }
        let tip = match RepoProbe::head_commit(self.repo)? {
            Some(tip) if self.reaches(tip.id(), to)? => tip,
            // The branch never moved, or someone moved it back: there is nothing to finish.
            _ => return CheckoutJournal::remove(self.repo).map(|()| Vec::new()),
        };
        let tree = tip.tree().map_err(Failure::git)?;
        let files = TreeEntries::list(&tree)?;
        journal
            .entries
            .retain(|entry| files.get(&entry.path).map(|(_, id)| id.to_string()) == entry.new);
        curia::warn!("finishing a merge that stopped", { count: journal.entries.len() });
        report.outside.extend(journal.outside.iter().cloned());
        self.apply(&journal, report)
    }

    fn reaches(&self, tip: Oid, commit: Oid) -> Result<bool, SyncError> {
        Ok(tip == commit
            || self
                .repo
                .graph_descendant_of(tip, commit)
                .map_err(Failure::git)?)
    }

    // The paths whose files changed since the last commit, so a checkout would lose the change,
    // and the files that cannot be replaced.
    pub fn blocked(&self, entries: &[CheckoutEntry]) -> Result<Vec<RepoPath>, SyncError> {
        let removed: HashSet<String> = entries
            .iter()
            .filter(|e| e.new.is_none())
            .map(|e| Workdir::name_key(&e.path))
            .collect();
        let mut blocked = Vec::new();
        for entry in entries.iter().filter(|e| e.write) {
            // A change of letter case only: the file under the old name is checked instead.
            if entry.old.is_none() && removed.contains(&Workdir::name_key(&entry.path)) {
                continue;
            }
            let free = match self.workdir.read(&entry.path)? {
                // A file where a folder must go, unless this merge removes it.
                _ if self.file_in_the_way(&entry.path, &removed) => false,
                Some(bytes) => {
                    self.check
                        .holds(&entry.path, &bytes, entry.new.as_deref())?
                        || self
                            .check
                            .holds(&entry.path, &bytes, entry.old.as_deref())?
                            && !self.read_only(&entry.path)
                }
                None => {
                    (entry.old.is_none() || entry.new.is_none())
                        && (!self.workdir.exists(&entry.path)
                            || self.empties(&entry.path, &removed))
                }
            };
            if !free {
                blocked.push(RepoPath::new(&entry.path).map_err(Failure::io)?);
            }
        }
        Ok(blocked)
    }

    fn read_only(&self, path: &str) -> bool {
        std::fs::metadata(self.workdir.root().join(path)).is_ok_and(|m| m.permissions().readonly())
    }

    fn file_in_the_way(&self, path: &str, removed: &HashSet<String>) -> bool {
        path.match_indices('/').any(|(end, _)| {
            let folder = &path[..end];
            self.workdir.root().join(folder).is_file()
                && !removed.contains(&Workdir::name_key(folder))
        })
    }

    // Whether this is a folder that the removals will leave empty.
    fn empties(&self, path: &str, removed: &HashSet<String>) -> bool {
        let root = self.workdir.root();
        root.join(path).is_dir()
            && WalkDir::new(root.join(path)).into_iter().all(|found| {
                found.is_ok_and(|found| {
                    found.file_type().is_dir()
                        || found.path().strip_prefix(root).is_ok_and(|inner| {
                            let inner = inner.to_string_lossy().replace('\\', "/");
                            removed.contains(&Workdir::name_key(&inner))
                        })
                })
            })
    }

    // Writes what the journal names. A file that cannot be written does not stop the others:
    // it stays in the journal and is returned. The journal is saved again as files are done,
    // so that a retry does not handle them twice.
    pub fn apply(
        &self,
        journal: &CheckoutJournal,
        report: &mut MergeReport,
    ) -> Result<Vec<CheckoutEntry>, SyncError> {
        let to = Oid::from_str(&journal.to).map_err(Failure::git)?;
        let tree = self
            .repo
            .find_commit(to)
            .and_then(|c| c.tree())
            .map_err(Failure::git)?;
        self.update_index(&tree, &journal.entries)?;

        // Removals first: a new name can differ from an old one only in letter case. Then the
        // attribute files: they decide the line ends of the files after them.
        let (removals, writes): (Vec<_>, Vec<_>) = journal
            .entries
            .iter()
            .filter(|e| e.write)
            .partition(|e| e.new.is_none());
        let (rules, others): (Vec<_>, Vec<_>) = writes
            .into_iter()
            .partition(|e| e.path.ends_with(".gitattributes"));

        let mut waiting = Vec::new();
        for entry in &removals {
            if self.delete(entry, report).is_err() {
                Self::wait(&mut waiting, entry);
            }
        }
        let mut left: Vec<&CheckoutEntry> = rules.iter().chain(&others).copied().collect();
        self.save_left(journal, &waiting, &left)?;
        for batch in [rules, others] {
            for (entry, content) in batch.iter().zip(self.contents(&tree, &batch)) {
                left.retain(|other| other.path != entry.path);
                match content.and_then(|content| self.write(journal, entry, &content, report)) {
                    // A second version was made: a retry must not make another.
                    Ok(true) => self.save_left(journal, &waiting, &left)?,
                    Ok(false) => {}
                    Err(_) => Self::wait(&mut waiting, entry),
                }
            }
            self.save_left(journal, &waiting, &left)?;
        }
        for entry in &waiting {
            report.skipped.push(SkippedFile {
                path: entry.path.clone(),
                reason: SkipReason::NotWritten,
            });
        }
        OutsideReader::fill(self.repo, &mut report.outside);
        Ok(waiting)
    }

    fn wait(waiting: &mut Vec<CheckoutEntry>, entry: &CheckoutEntry) {
        // No field: the text of the error holds the path of the file.
        curia::warn!("a merged file waits to be written");
        waiting.push(entry.clone());
    }

    fn save_left(
        &self,
        journal: &CheckoutJournal,
        waiting: &[CheckoutEntry],
        left: &[&CheckoutEntry],
    ) -> Result<(), SyncError> {
        let entries: Vec<CheckoutEntry> = waiting
            .iter()
            .chain(left.iter().copied())
            .cloned()
            .collect();
        if entries.is_empty() {
            return CheckoutJournal::remove(self.repo);
        }
        CheckoutJournal {
            entries,
            ..journal.clone()
        }
        .save(self.repo)
    }

    // The bytes for each entry, in order. One that cannot be made fails alone.
    fn contents(
        &self,
        tree: &Tree<'_>,
        entries: &[&CheckoutEntry],
    ) -> Vec<Result<Vec<u8>, SyncError>> {
        let paths: Vec<String> = entries.iter().map(|e| e.path.clone()).collect();
        match self.workdir.smudged(tree, &paths) {
            Ok(contents) => contents.into_iter().map(Ok).collect(),
            Err(_) => paths
                .into_iter()
                .map(|path| {
                    self.workdir
                        .smudged(tree, &[path])
                        .map(|mut found| found.pop().unwrap_or_default())
                })
                .collect(),
        }
    }

    fn update_index(&self, tree: &Tree<'_>, entries: &[CheckoutEntry]) -> Result<(), SyncError> {
        let mut index = self.repo.index().map_err(Failure::git)?;
        index.read(false).map_err(Failure::git)?;
        // A name that this system cannot hold cannot be added by its path. The whole tree is
        // read then, or the next commit would delete that file.
        if entries.iter().any(|e| Workdir::bad_name(&e.path)) {
            index.read_tree(tree).map_err(Failure::git)?;
            return index.write().map_err(Failure::git);
        }
        for entry in entries.iter().filter(|e| e.new.is_none()) {
            index
                .remove_path(Path::new(&entry.path))
                .map_err(Failure::git)?;
        }
        for entry in entries {
            if let Some(new) = &entry.new {
                let id = Oid::from_str(new).map_err(Failure::git)?;
                index
                    .add(&TreeEntries::index_entry(&entry.path, entry.mode, id))
                    .map_err(Failure::git)?;
            }
        }
        index.write().map_err(Failure::git)
    }

    // The file is set aside, looked at there, and only then removed, so that no save between
    // the look and the removal can be lost. After a crash it gets its name back. An edited file
    // stays; the next commit brings it back.
    fn delete(&self, entry: &CheckoutEntry, report: &mut MergeReport) -> Result<(), SyncError> {
        let old = entry.old.as_deref();
        match self.workdir.read(&entry.path)? {
            Some(bytes) if self.check.holds(&entry.path, &bytes, old)? => {}
            _ => return Ok(()),
        }
        let failed = |e: std::io::Error| Failure::io(format!("{}: {e}", entry.path));
        let target = self.workdir.target(&entry.path)?;
        let aside = SetAside::take(&target).map_err(failed)?;
        let gone = match std::fs::read(aside.path()) {
            Ok(bytes) => self.check.holds(&entry.path, &bytes, old)?,
            Err(_) => false,
        };
        if !gone {
            // It changed in between. It goes back, with a number if the name is in use again.
            return aside.put_back().map(drop).map_err(failed);
        }
        if let Err(e) = std::fs::remove_file(aside.path()) {
            aside.put_back().map_err(failed)?;
            return Err(failed(e));
        }
        self.workdir.prune(&target);
        report
            .removed
            .push(RepoPath::new(&entry.path).map_err(Failure::io)?);
        Ok(())
    }

    // Puts one new file in place. True when it made a second version instead.
    fn write(
        &self,
        journal: &CheckoutJournal,
        entry: &CheckoutEntry,
        content: &[u8],
        report: &mut MergeReport,
    ) -> Result<bool, SyncError> {
        if self.place(entry, content)? {
            report
                .updated
                .push(RepoPath::new(&entry.path).map_err(Failure::io)?);
        } else if let Some(bytes) = self.workdir.read(&entry.path)?
            && !self
                .check
                .holds(&entry.path, &bytes, entry.new.as_deref())?
        {
            self.keep_both(journal, entry, &bytes, content, report)?;
            // The file holds words of this device, which the text from before lacks.
            for change in &mut report.outside {
                if change.path.as_str() == entry.path {
                    change.before = None;
                    change.before_text = None;
                }
            }
            return Ok(true);
        }
        Ok(false)
    }

    // Writes the new content where the file still holds the old one, or where it is gone. The
    // file is checked again right before it is replaced.
    fn place(&self, entry: &CheckoutEntry, content: &[u8]) -> Result<bool, SyncError> {
        let target = self.folder_for(&entry.path)?;
        let written = match self.workdir.read(&entry.path)? {
            Some(bytes) => {
                if self
                    .check
                    .holds(&entry.path, &bytes, entry.new.as_deref())?
                    || !self
                        .check
                        .holds(&entry.path, &bytes, entry.old.as_deref())?
                {
                    return Ok(false);
                }
                AtomicFile::replace(&target, content, &SourceText::version_of(&bytes))
            }
            None => AtomicFile::create(&target, content),
        }
        .map_err(|e| Failure::io(format!("{}: {e}", entry.path)))?;
        if written {
            Self::set_mode(&target, entry.mode)?;
        }
        Ok(written)
    }

    // The file was edited while the merge ran. The edit stays where it is.
    fn keep_both(
        &self,
        journal: &CheckoutJournal,
        entry: &CheckoutEntry,
        mine: &[u8],
        other: &[u8],
        report: &mut MergeReport,
    ) -> Result<(), SyncError> {
        let base = match &entry.old {
            Some(old) => {
                let id = Oid::from_str(old).map_err(Failure::git)?;
                let blob = self.repo.find_blob(id).map_err(Failure::git)?;
                String::from_utf8(blob.content().to_vec()).ok()
            }
            None => None,
        };
        let mine_text = std::str::from_utf8(mine).ok();
        let other_text = std::str::from_utf8(other).ok();
        let target = self.folder_for(&entry.path)?;
        if let (Some(base), Some(mine_text), Some(other_text)) = (&base, mine_text, other_text)
            && let Some(merged) = self.merge_lines(&entry.path, base, mine_text, other_text)?
            && AtomicFile::replace(&target, merged.as_bytes(), &SourceText::version_of(mine))
                .map_err(|e| Failure::io(format!("{}: {e}", entry.path)))?
        {
            return Ok(());
        }
        let mut taken = HashSet::new();
        let beside = loop {
            let name = ConflictNamer::name_for(
                &self.workdir,
                &mut taken,
                &entry.path,
                (&journal.device, journal.seconds),
                Some(other),
            );
            let target = self.folder_for(&name)?;
            if AtomicFile::create(&target, other).map_err(Failure::io)?
                || std::fs::read(&target).is_ok_and(|there| there == other)
            {
                break name;
            }
        };
        report.conflicts.push(Conflict {
            path: entry.path.clone(),
            other_path: beside,
            mine: ConflictSide {
                device: String::new(),
                at_ms: 0,
                text: mine_text.unwrap_or_default().to_string(),
            },
            other: ConflictSide {
                device: journal.device.clone(),
                at_ms: journal.seconds.max(0) as u64 * 1000,
                text: other_text.unwrap_or_default().to_string(),
            },
        });
        Ok(())
    }

    // A merge of the three texts, or None when they clash. Where git converts line ends, they
    // are compared with LF, and the result takes the line ends of the incoming file.
    fn merge_lines(
        &self,
        path: &str,
        base: &str,
        mine: &str,
        other: &str,
    ) -> Result<Option<String>, SyncError> {
        let converts = self.check.converts(path)?;
        let plain = |text: &str| {
            if converts {
                text.replace("\r\n", "\n")
            } else {
                text.to_string()
            }
        };
        Ok(
            match TextMerger::merge(&plain(base), &plain(mine), &plain(other)) {
                TextMerge::Clean(merged) if converts && other.contains("\r\n") => {
                    Some(merged.replace('\n', "\r\n"))
                }
                TextMerge::Clean(merged) => Some(merged),
                TextMerge::Conflict => None,
            },
        )
    }

    // The path on disk, with its folder made.
    fn folder_for(&self, path: &str) -> Result<PathBuf, SyncError> {
        let target = self.workdir.target(path)?;
        if let Some(folder) = target.parent() {
            std::fs::create_dir_all(folder).map_err(|e| Failure::io(format!("{path}: {e}")))?;
        }
        Ok(target)
    }

    #[cfg(unix)]
    fn set_mode(target: &Path, mode: u32) -> Result<(), SyncError> {
        if mode == 0o100755 {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(target, std::fs::Permissions::from_mode(0o755))
                .map_err(Failure::io)?;
        }
        Ok(())
    }

    #[cfg(not(unix))]
    fn set_mode(_target: &Path, _mode: u32) -> Result<(), SyncError> {
        Ok(())
    }
}
