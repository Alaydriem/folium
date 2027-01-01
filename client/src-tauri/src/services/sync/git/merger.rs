use std::collections::HashSet;

use common::errors::SyncError;
use common::structs::RepoPath;
use common::structs::sync::backend::{Author, MergeReport, SkipReason, SkippedFile};
use git2::{ErrorCode, Repository};
use tauri_plugin_curia::curia;

use super::branch_move::BranchMove;
use super::checkout::Checkout;
use super::checkout_entry::CheckoutEntry;
use super::checkout_journal::CheckoutJournal;
use super::committer::Committer;
use super::failure::Failure;
use super::outside_reader::OutsideReader;
use super::repo_probe::RepoProbe;
use super::tree_entries::TreeEntries;
use super::tree_merge::TreeMerge;
use super::workdir::Workdir;

// Brings one commit of the remote into the branch and the folder.
pub(crate) struct Merger<'r, 'a> {
    repo: &'r Repository,
    author: Option<&'a Author>,
}

impl<'r, 'a> Merger<'r, 'a> {
    pub fn new(repo: &'r Repository, author: Option<&'a Author>) -> Self {
        Self { repo, author }
    }

    // `tip` is the commit that the caller checked.
    pub fn run(&self, branch: &str, device: &str, tip: &str) -> Result<MergeReport, SyncError> {
        let mut report = MergeReport::default();
        let checkout = Checkout::new(self.repo)?;
        let waiting = checkout.recover(&mut report)?;
        let theirs = git2::Oid::from_str(tip)
            .and_then(|id| self.repo.find_commit(id))
            .map_err(|_| SyncError::RepoMoved)?;
        let ours = RepoProbe::head_commit(self.repo)?;
        let mut base = None;
        if let Some(ours) = &ours {
            let id = self
                .repo
                .merge_base(ours.id(), theirs.id())
                .map_err(|e| match e.code() {
                    ErrorCode::NotFound => SyncError::UnrelatedHistories,
                    _ => Failure::git(e),
                })?;
            if id == theirs.id() {
                return Ok(report);
            }
            base = Some(id);
        }

        let merged = TreeMerge::new(self.repo, ours.as_ref(), &theirs, base, device)?.run()?;
        let mut entries = self.changes(ours.as_ref(), merged.tree, &mut report)?;
        // Such a file cannot be written. An index that moved on without it would let another
        // git program commit the old content back, so nothing is merged.
        let filtered: Vec<RepoPath> = report
            .skipped
            .iter()
            .filter(|s| s.reason == SkipReason::Filtered)
            .map(|s| RepoPath::new(&s.path).map_err(Failure::io))
            .collect::<Result<_, _>>()?;
        if !filtered.is_empty() {
            return Err(SyncError::FilteredFiles { paths: filtered });
        }
        report.blocked = checkout.blocked(&entries)?;
        if !report.blocked.is_empty() {
            return Ok(report);
        }
        // Every content is made once before anything changes: a failure here changes nothing.
        // A name that changes between file and folder cannot be made while HEAD holds the
        // other kind; the checkout makes it, and it waits if that fails.
        let inside = |path: &str, folder: &str| {
            path.strip_prefix(folder)
                .is_some_and(|rest| rest.starts_with('/'))
        };
        let changes_kind = |path: &str| {
            entries
                .iter()
                .filter(|e| e.new.is_none())
                .any(|removed| inside(&removed.path, path) || inside(path, &removed.path))
        };
        let written: Vec<String> = entries
            .iter()
            .filter(|e| e.write && e.new.is_some() && !changes_kind(&e.path))
            .map(|e| e.path.clone())
            .collect();
        let merged_tree = self.repo.find_tree(merged.tree).map_err(Failure::git)?;
        Workdir::new(self.repo)?.smudged(&merged_tree, &written)?;

        // A fast forward takes their commit; anything else needs a commit of two parents.
        let forward = base == ours.as_ref().map(|c| c.id()) && theirs.tree_id() == merged.tree;
        let target = if forward {
            theirs.id()
        } else {
            let signature = Committer::signature(self.repo, self.author)?;
            let parents: Vec<&git2::Commit<'_>> = ours.iter().chain([&theirs]).collect();
            let message = format!("Merge\n\n{}\n", Committer::device_line(device));
            self.repo
                .commit(
                    None,
                    &signature,
                    &signature,
                    &message,
                    &merged_tree,
                    &parents,
                )
                .map_err(Failure::git)?
        };
        // What still waits from a merge before stays in the journal.
        let new: HashSet<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        let carried: Vec<CheckoutEntry> = waiting
            .into_iter()
            .filter(|e| !new.contains(e.path.as_str()))
            .collect();
        entries.extend(carried);
        // The marks are an extra: a failure to read them stops no merge.
        let ours_id = ours.as_ref().map(git2::Commit::id);
        let outside =
            OutsideReader::read(self.repo, ours_id, theirs.id(), forward).unwrap_or_else(|_| {
                curia::warn!("could not read what other programs changed");
                Vec::new()
            });
        // With those of a merge before whose files still wait.
        report.outside.extend(outside);
        // This device has commits of its own, whose words the text from before can lack.
        if !forward {
            for change in &mut report.outside {
                change.before = None;
                change.before_text = None;
            }
        }
        let journal = CheckoutJournal {
            to: target.to_string(),
            branch: branch.to_string(),
            device: Committer::device_of(&theirs).unwrap_or_else(|| "other device".to_string()),
            seconds: theirs.time().seconds(),
            entries,
            outside: report.outside.clone(),
        };
        journal.save(self.repo)?;
        if let Err(e) = BranchMove::advance(self.repo, branch, ours_id, target) {
            CheckoutJournal::remove(self.repo)?;
            return Err(e);
        }
        // An entry that waited before is listed again by this run of the journal.
        report
            .skipped
            .retain(|s| s.reason != SkipReason::NotWritten);
        checkout.apply(&journal, &mut report)?;
        report.commit = Some(target.to_string());
        report.conflicts.extend(merged.conflicts);
        report.skipped.extend(merged.skipped);
        Ok(report)
    }

    // The files a merge changes, from our tree to the merged one.
    fn changes(
        &self,
        ours: Option<&git2::Commit<'_>>,
        tree: git2::Oid,
        report: &mut MergeReport,
    ) -> Result<Vec<CheckoutEntry>, SyncError> {
        let before = match ours {
            Some(commit) => TreeEntries::list(&commit.tree().map_err(Failure::git)?)?,
            None => Default::default(),
        };
        let after = TreeEntries::list(&self.repo.find_tree(tree).map_err(Failure::git)?)?;
        let workdir = Workdir::new(self.repo)?;
        // Names that were one file here already: neither may be written over the other.
        let mut seen = HashSet::new();
        let shared: HashSet<String> = before
            .keys()
            .map(|path| Workdir::name_key(path))
            .filter(|key| !seen.insert(key.clone()))
            .collect();
        let paths: std::collections::BTreeSet<&String> =
            before.keys().chain(after.keys()).collect();
        let mut entries = Vec::new();
        for path in paths {
            let (old, new) = (before.get(path), after.get(path));
            if old == new {
                continue;
            }
            let mode = new.or(old).map_or(0o100644, |(mode, _)| *mode);
            let reason = match workdir.skip_reason(path, mode as i32)? {
                Some(reason) => Some(reason),
                None => (shared.contains(&Workdir::name_key(path))
                    && !workdir.listed_exactly(path))
                .then_some(SkipReason::NameCollision),
            };
            if let Some(reason) = reason {
                report.skipped.push(SkippedFile {
                    path: path.clone(),
                    reason,
                });
            }
            entries.push(CheckoutEntry {
                path: path.clone(),
                old: old.map(|(_, id)| id.to_string()),
                new: new.map(|(_, id)| id.to_string()),
                mode,
                write: reason.is_none(),
            });
        }
        Ok(entries)
    }
}
