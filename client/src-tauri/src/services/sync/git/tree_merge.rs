use std::collections::{BTreeMap, HashSet};

use common::errors::SyncError;
use common::structs::sync::backend::{SkipReason, SkippedFile};
use common::structs::{Conflict, ConflictSide};
use git2::{Commit, IndexEntry, MergeOptions, Oid, Repository};

use super::conflict_namer::ConflictNamer;
use super::failure::Failure;
use super::item_merge::ItemMerge;
use super::merge_history::MergeHistory;
use super::merged_tree::MergedTree;
use super::name_separator::NameSeparator;
use super::tree_entries::TreeEntries;
use super::tree_writer::TreeWriter;
use super::workdir::Workdir;
use crate::services::files::{TextMerge, TextMerger};

// Joins their commit into ours. Both texts of every clash stay, and no file gets a marker.
pub(crate) struct TreeMerge<'r, 'c> {
    repo: &'r Repository,
    workdir: Workdir<'r>,
    ours: Option<&'c Commit<'r>>,
    theirs: &'c Commit<'r>,
    base: Option<Oid>,
    history: MergeHistory<'r, 'c>,
    device: String,
    // Path to mode and blob, for every file of the result.
    files: BTreeMap<String, (u32, Oid)>,
    taken: HashSet<String>,
    conflicts: Vec<Conflict>,
    skipped: Vec<SkippedFile>,
}

impl<'r, 'c> TreeMerge<'r, 'c> {
    pub fn new(
        repo: &'r Repository,
        ours: Option<&'c Commit<'r>>,
        theirs: &'c Commit<'r>,
        base: Option<Oid>,
        device: &str,
    ) -> Result<Self, SyncError> {
        Ok(Self {
            repo,
            workdir: Workdir::new(repo)?,
            ours,
            theirs,
            base,
            history: MergeHistory::new(repo, theirs, base),
            device: device.to_string(),
            files: BTreeMap::new(),
            taken: HashSet::new(),
            conflicts: Vec::new(),
            skipped: Vec::new(),
        })
    }

    pub fn run(mut self) -> Result<MergedTree, SyncError> {
        let theirs_tree = self.theirs.tree().map_err(Failure::git)?;
        match self.ours {
            Some(ours) if self.base != Some(ours.id()) => {
                self.join(ours)?;
                for file in ItemMerge::FILES {
                    self.join_items(ours, file)?;
                }
            }
            _ => self.files = TreeEntries::list(&theirs_tree)?,
        }
        let mine = match self.ours {
            Some(ours) => TreeEntries::list(&ours.tree().map_err(Failure::git)?)?,
            None => BTreeMap::new(),
        };
        NameSeparator::new(
            &self.workdir,
            self.history.their_device(),
            self.theirs.time().seconds(),
        )
        .separate(&mut self.files, &mine);

        let files: Vec<(&str, u32, Oid)> = self
            .files
            .iter()
            .map(|(path, (mode, id))| (path.as_str(), *mode, *id))
            .collect();
        Ok(MergedTree {
            tree: TreeWriter::write(self.repo, &files)?,
            conflicts: self.conflicts,
            skipped: self.skipped,
        })
    }

    fn join(&mut self, ours: &Commit<'r>) -> Result<(), SyncError> {
        let mut options = MergeOptions::new();
        options.find_renames(true);
        let index = self
            .repo
            .merge_commits(ours, self.theirs, Some(&options))
            .map_err(Failure::git)?;
        for entry in index.iter() {
            // Stages 1 to 3 are the sides of a clash.
            if (entry.flags >> 12) & 3 == 0 {
                let path = Self::text_path(&entry)?;
                self.files.insert(path, (entry.mode, entry.id));
            }
        }
        self.taken = self.files.keys().map(|p| Workdir::name_key(p)).collect();
        if !index.has_conflicts() {
            return Ok(());
        }
        let clashes: Vec<git2::IndexConflict> = index
            .conflicts()
            .map_err(Failure::git)?
            .collect::<Result<_, _>>()
            .map_err(Failure::git)?;
        for clash in clashes {
            self.resolve(clash)?;
        }
        Ok(())
    }

    fn resolve(&mut self, clash: git2::IndexConflict) -> Result<(), SyncError> {
        match (clash.our, clash.their) {
            (Some(mine), Some(other)) => {
                let path = Self::text_path(&mine)?;
                let other_path = Self::text_path(&other)?;
                if path == other_path && ItemMerge::is_for(&path) {
                    self.keep(path, mine.mode, mine.id);
                } else if path != other_path {
                    // Two renames, or a rename onto another file: each keeps its own name.
                    self.keep(path.clone(), mine.mode, mine.id);
                    if self.files.contains_key(&other_path) {
                        self.put_beside(&path, &mine, &other)?;
                    } else {
                        self.keep(other_path, other.mode, other.id);
                    }
                } else if mine.id == other.id {
                    self.keep(path, mine.mode, mine.id);
                } else if let Some(merged) =
                    self.merge_text(clash.ancestor.as_ref(), &mine, &other)?
                {
                    self.keep(path, mine.mode, merged);
                } else {
                    self.keep(path.clone(), mine.mode, mine.id);
                    self.put_beside(&path, &mine, &other)?;
                }
            }
            // Deleted on one side and edited on the other: the edit stays.
            (Some(mine), None) => self.keep(Self::text_path(&mine)?, mine.mode, mine.id),
            (None, Some(other)) => self.keep(Self::text_path(&other)?, other.mode, other.id),
            (None, None) => {}
        }
        Ok(())
    }

    fn keep(&mut self, path: String, mode: u32, id: Oid) {
        self.taken.insert(Workdir::name_key(&path));
        self.files.insert(path, (mode, id));
    }

    fn put_beside(
        &mut self,
        path: &str,
        mine: &IndexEntry,
        other: &IndexEntry,
    ) -> Result<(), SyncError> {
        let other_path = Self::text_path(other)?;
        // A submodule or a link has no second file to show; their commit stays in history.
        if mine.mode == 0o160000 || other.mode == 0o160000 {
            self.skipped.push(SkippedFile {
                path: path.to_string(),
                reason: SkipReason::Submodule,
            });
            return Ok(());
        }
        let (device, seconds) = self.history.their_change(&other_path)?;
        let beside = ConflictNamer::name(&self.workdir, &mut self.taken, path, &device, seconds);
        self.files.insert(beside.clone(), (other.mode, other.id));
        self.note_conflict(path, &beside, mine.id, other.id, device, seconds)
    }

    fn note_conflict(
        &mut self,
        path: &str,
        other_path: &str,
        mine: Oid,
        other: Oid,
        other_device: String,
        other_seconds: i64,
    ) -> Result<(), SyncError> {
        let mine_seconds = self.ours.map_or(0, |c| c.time().seconds());
        let conflict = Conflict {
            path: path.to_string(),
            other_path: other_path.to_string(),
            mine: ConflictSide {
                device: self.device.clone(),
                at_ms: mine_seconds.max(0) as u64 * 1000,
                text: self.text(mine)?.unwrap_or_default(),
            },
            other: ConflictSide {
                device: other_device,
                at_ms: other_seconds.max(0) as u64 * 1000,
                text: self.text(other)?.unwrap_or_default(),
            },
        };
        self.conflicts.push(conflict);
        Ok(())
    }

    fn merge_text(
        &self,
        base: Option<&IndexEntry>,
        mine: &IndexEntry,
        other: &IndexEntry,
    ) -> Result<Option<Oid>, SyncError> {
        let Some(base) = base else {
            return Ok(None);
        };
        let (Some(base), Some(mine), Some(other)) = (
            self.text(base.id)?,
            self.text(mine.id)?,
            self.text(other.id)?,
        ) else {
            return Ok(None);
        };
        match TextMerger::merge(&base, &mine, &other) {
            TextMerge::Clean(merged) => self
                .repo
                .blob(merged.as_bytes())
                .map(Some)
                .map_err(Failure::git),
            TextMerge::Conflict => Ok(None),
        }
    }

    // None for a binary file.
    fn text(&self, id: Oid) -> Result<Option<String>, SyncError> {
        let blob = self.repo.find_blob(id).map_err(Failure::git)?;
        if blob.content().contains(&0) {
            return Ok(None);
        }
        Ok(std::str::from_utf8(blob.content()).ok().map(str::to_string))
    }

    // git merges these files line by line, which can leave one item twice or a broken file.
    fn join_items(&mut self, ours: &Commit<'r>, file: &ItemMerge) -> Result<(), SyncError> {
        let base = match self.base {
            Some(id) => Some(self.repo.find_commit(id).map_err(Failure::git)?),
            None => None,
        };
        let base = self.history.blob_at(base.as_ref(), file.path)?;
        let mine = self.history.blob_at(Some(ours), file.path)?;
        let other = self.history.blob_at(Some(self.theirs), file.path)?;
        let (Some(mine), Some(other)) = (mine, other) else {
            return Ok(());
        };
        if mine == other || Some(mine) == base || Some(other) == base {
            return Ok(());
        }
        let content = |id: Oid| -> Result<Vec<u8>, SyncError> {
            Ok(self
                .repo
                .find_blob(id)
                .map_err(Failure::git)?
                .content()
                .to_vec())
        };
        let base_content = match base {
            Some(id) => content(id)?,
            None => Vec::new(),
        };
        let (_, mine_time) = self.history.last_change(ours.id(), file.path)?;
        let (device, other_time) = self.history.their_change(file.path)?;
        let merged = file.merge(
            &base_content,
            &content(mine)?,
            &content(other)?,
            mine_time >= other_time,
        );
        match merged {
            Some(bytes) => {
                let id = self.repo.blob(&bytes).map_err(Failure::git)?;
                self.keep(file.path.to_string(), 0o100644, id);
            }
            None => {
                self.keep(file.path.to_string(), 0o100644, mine);
                let beside = ConflictNamer::name(
                    &self.workdir,
                    &mut self.taken,
                    file.path,
                    &device,
                    other_time,
                );
                self.files.insert(beside.clone(), (0o100644, other));
                self.note_conflict(file.path, &beside, mine, other, device, other_time)?;
            }
        }
        Ok(())
    }

    fn text_path(entry: &IndexEntry) -> Result<String, SyncError> {
        String::from_utf8(entry.path.clone())
            .map_err(|_| SyncError::Git("a file name is not UTF-8".to_string()))
    }
}
