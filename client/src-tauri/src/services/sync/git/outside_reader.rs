use std::collections::BTreeMap;

use common::errors::SyncError;
use common::structs::RepoPath;
use common::structs::sync::backend::{OutsideBefore, OutsideChange};
use git2::{Commit, Oid, Repository, Sort};
use tauri_plugin_curia::curia;

use super::failure::Failure;
use super::history_reader::HistoryReader;
use super::incoming_reader::IncomingReader;
use super::outside_lines::OutsideLines;
use crate::services::read_notes::ReadNotes;

// Reads which files the incoming commits say that another program changed.
pub(crate) struct OutsideReader;

impl OutsideReader {
    // For the commits that `theirs` has and `ours` does not. A file is given once, by its last
    // name in these commits, with the newest time. A deleted file is not given. With `forward`,
    // when `ours` has nothing of its own, it also says where the text from before the first
    // commit that named the file is.
    pub fn read(
        repo: &Repository,
        ours: Option<Oid>,
        theirs: Oid,
        forward: bool,
    ) -> Result<Vec<OutsideChange>, SyncError> {
        let mut walk = repo.revwalk().map_err(Failure::git)?;
        // The oldest first, so that a later rename moves what an earlier commit named.
        walk.set_sorting(Sort::TOPOLOGICAL | Sort::REVERSE)
            .map_err(Failure::git)?;
        walk.push(theirs).map_err(Failure::git)?;
        if let Some(ours) = ours {
            walk.hide(ours).map_err(Failure::git)?;
        }
        let mut found = BTreeMap::new();
        for id in walk {
            let commit = repo
                .find_commit(id.map_err(Failure::git)?)
                .map_err(Failure::git)?;
            // A merge only carries what other commits changed.
            if commit.parent_count() <= 1 {
                Self::take(repo, &commit, ours.filter(|_| forward), &mut found)?;
            }
        }
        Ok(found
            .into_iter()
            .map(|(path, (at_ms, before))| OutsideChange {
                path,
                at_ms,
                before,
                before_text: None,
            })
            .collect())
    }

    // Reads the texts from before, for the notes. One that cannot be read stays out, and the
    // device then keeps the text that it has.
    pub fn fill(repo: &Repository, changes: &mut [OutsideChange]) {
        // By commit: a checkout for each note would hold the write lock for long.
        let mut commits: BTreeMap<String, Vec<(usize, RepoPath)>> = BTreeMap::new();
        for (at, change) in changes.iter().enumerate() {
            let Some(before) = &change.before else {
                continue;
            };
            if change.before_text.is_none() && ReadNotes::is_note(change.path.as_str()) {
                let notes = commits.entry(before.commit.clone()).or_default();
                notes.push((at, before.path.clone()));
            }
        }
        let mut failed = false;
        for (commit, notes) in commits {
            let paths: Vec<&RepoPath> = notes.iter().map(|(_, path)| path).collect();
            let Ok(texts) = HistoryReader::files_at(repo, &commit, &paths, ReadNotes::LIMIT) else {
                failed = true;
                continue;
            };
            for ((at, _), text) in notes.iter().zip(texts) {
                match text {
                    Ok(text) => changes[*at].before_text = text,
                    Err(_) => failed = true,
                }
            }
        }
        if failed {
            curia::warn!("could not read a text from before a change");
        }
    }

    fn take(
        repo: &Repository,
        commit: &Commit<'_>,
        here: Option<Oid>,
        found: &mut BTreeMap<RepoPath, (u64, Option<OutsideBefore>)>,
    ) -> Result<(), SyncError> {
        let message = String::from_utf8_lossy(commit.message_bytes());
        let lines = OutsideLines::read(&message);
        if lines.names_nothing() && found.is_empty() {
            return Ok(());
        }
        let before = match commit.parents().next() {
            Some(parent) => Some(parent.tree().map_err(Failure::git)?),
            None => None,
        };
        let tree = commit.tree().map_err(Failure::git)?;
        // It leaves out a path that is no `RepoPath`.
        let changes = IncomingReader::between(repo, before.as_ref(), &tree)?;
        for gone in &changes.deleted {
            found.remove(&gone.path);
        }
        // All old names leave first: two files can swap their names in one commit.
        let moved: Vec<(&RepoPath, (u64, Option<OutsideBefore>))> = changes
            .renamed
            .iter()
            .filter_map(|r| found.remove(&r.from).map(|named| (&r.to, named)))
            .collect();
        found.extend(moved.into_iter().map(|(to, named)| (to.clone(), named)));

        let at_ms = commit.time().seconds().max(0) as u64 * 1000;
        let changed = changes
            .added
            .iter()
            .chain(&changes.modified)
            .chain(changes.renamed.iter().map(|r| &r.to));
        // A commit beside what is here can lack words that are read here already.
        let parent = match (here, commit.parent_ids().next()) {
            (Some(here), Some(parent)) => (parent == here
                || repo
                    .graph_descendant_of(parent, here)
                    .map_err(Failure::git)?)
            .then_some(parent),
            _ => None,
        };
        for path in changed.filter(|path| lines.names(path.as_str())) {
            let named = found.entry(path.clone()).or_insert_with(|| {
                let before = parent
                    .filter(|_| !changes.added.contains(path))
                    .map(|parent| OutsideBefore {
                        commit: parent.to_string(),
                        path: changes
                            .renamed
                            .iter()
                            .find(|r| r.to == *path)
                            .map_or_else(|| path.clone(), |r| r.from.clone()),
                    });
                (at_ms, before)
            });
            named.0 = named.0.max(at_ms);
        }
        Ok(())
    }
}
