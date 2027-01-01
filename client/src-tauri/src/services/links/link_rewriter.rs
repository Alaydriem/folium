use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use common::request::SaveRequest;
use common::response::SaveOutcome;
use common::structs::{
    AppEvent, ChangeSource, RenamePreview, RepoChanged, RepoPath, TextEdit, UnreadNote,
};
use tauri_plugin_curia::curia;

use super::{
    IndexKeeper, LinkResolver, NoteParser, NoteRewrite, RenameJournal, RenamePlan, RepoIndex,
    Retarget, StoredLink,
};
use crate::events::EventBus;
use crate::services::artifacts::ArtifactStorage;
use crate::services::files::{
    AtomicFile, EntryMove, FileRetry, FileService, NoteFolder, OpenRepo, SourceText,
};
use crate::services::graph::LayoutFile;
use crate::services::look::LookFile;
use crate::services::read_notes::ReadNotes;
use crate::services::repos::RepoService;

// Moves a file or a folder, updates the links that would break and takes the places in the graph
// and the look along. All of it happens, or none.
pub struct LinkRewriter {
    index: Arc<IndexKeeper>,
    repos: Arc<RepoService>,
    files: Arc<FileService>,
    events: EventBus,
    storage: Arc<ArtifactStorage>,
    journal: Arc<RenameJournal>,
    read_notes: Arc<ReadNotes>,
}

impl LinkRewriter {
    pub fn new(
        index: Arc<IndexKeeper>,
        repos: Arc<RepoService>,
        files: Arc<FileService>,
        events: EventBus,
        storage: Arc<ArtifactStorage>,
        journal: Arc<RenameJournal>,
        read_notes: Arc<ReadNotes>,
    ) -> Self {
        Self {
            index,
            repos,
            files,
            events,
            storage,
            journal,
            read_notes,
        }
    }

    // Writes nothing of its own. It first finishes a rename that the app did not get to end.
    pub async fn plan(
        &self,
        repo_id: &str,
        from: RepoPath,
        to: RepoPath,
    ) -> Result<RenamePlan, anyhow::Error> {
        self.recover(repo_id).await?;
        let mut plan = RenamePlan {
            repo_id: repo_id.to_string(),
            from,
            to,
            attachments: Vec::new(),
            notes: Vec::new(),
            unread: Vec::new(),
        };
        if plan.from == plan.to {
            return Ok(plan);
        }

        // Every note, so that no link of a large one is missed.
        let index = self.index.index_with(repo_id, None).await?;
        let root = self.repos.root(repo_id)?;
        let (folder, from, to) = (root.clone(), plan.from.clone(), plan.to.clone());
        let (retarget, attachments, mut affected, skipped) =
            tokio::task::spawn_blocking(move || {
                let attachments = NoteFolder::moves(&folder, &from, &to)?;
                let mut moves = vec![EntryMove { from, to }];
                moves.extend(attachments.iter().cloned());
                let retarget = Retarget::new(index.files(), moves);
                let resolver = LinkResolver::new(index.files());
                let mut affected: Vec<RepoPath> = Vec::new();
                for links in index.all_links() {
                    for (path, StoredLink { raw, link }) in &links {
                        // Cheap to skip: a link with no file stays as it is.
                        if resolver.resolve(path, link).path.is_some()
                            && retarget.target(path, link, raw)?.is_some()
                            && affected.last().is_none_or(|last| last.as_str() != path)
                        {
                            affected.push(RepoPath::new(path)?);
                        }
                    }
                }
                // With a link that is not known, the rename would break it without a word.
                if index.failed() {
                    anyhow::bail!(
                        "nothing was renamed, because the links could not be read; try again"
                    );
                }
                let skipped: Vec<String> = index.skipped().keys().cloned().collect();
                Ok::<_, anyhow::Error>((Arc::new(retarget), attachments, affected, skipped))
            })
            .await??;
        plan.attachments = attachments;

        // A note that the index could not read may be readable by now.
        for path in skipped {
            let (folder, name) = (root.clone(), path.clone());
            let read = tokio::task::spawn_blocking(move || RepoIndex::read_note(&folder, &name));
            match read.await? {
                Ok(_) => affected.push(RepoPath::new(&path)?),
                Err(unread) => plan.unread.push(UnreadNote {
                    path,
                    reason: unread.reason,
                }),
            }
        }

        for path in affected {
            // The note as it is now, so the edits fit the version they are written for.
            let document = match self.files.open(repo_id, path.clone()).await {
                Ok(document) => document,
                Err(e) => {
                    plan.unread.push(UnreadNote {
                        path: path.to_string(),
                        reason: e.to_string(),
                    });
                    continue;
                }
            };
            let (moves, note) = (retarget.clone(), path.clone());
            let text = document.text;
            let edits =
                tokio::task::spawn_blocking(move || Self::edits(&moves, note.as_str(), &text))
                    .await??;
            if !edits.is_empty() {
                plan.notes.push(NoteRewrite {
                    path: RepoPath::new(&retarget.moved(path.as_str()))?,
                    version: document.version,
                    edits,
                    read_only: document.read_only,
                });
            }
        }
        Ok(plan)
    }

    // `accepted` names the notes that could not be read and that the operator goes on without.
    pub async fn apply(
        &self,
        plan: RenamePlan,
        accepted: &[String],
    ) -> Result<RenamePreview, anyhow::Error> {
        let _held = self.journal.hold(&plan.repo_id).await;
        self.finish(&plan.repo_id).await?;
        let preview = plan.preview();
        let refused: Vec<&str> = plan
            .unread
            .iter()
            .filter(|note| !accepted.contains(&note.path))
            .map(|note| note.path.as_str())
            .collect();
        if !refused.is_empty() {
            anyhow::bail!(
                "nothing was renamed, because these notes could not be read and their links would not change: {}",
                refused.join(", ")
            );
        }
        if let Some(note) = plan.notes.iter().find(|note| note.read_only.is_some()) {
            anyhow::bail!(
                "nothing was renamed, because a note that links here cannot be changed: {}",
                note.path
            );
        }
        if plan.from == plan.to {
            return Ok(preview);
        }

        self.journal.write(&plan)?;
        let repo_id = plan.repo_id.clone();
        let (from, to) = (plan.from.clone(), plan.to.clone());
        let attachments = plan.attachments.clone();
        let done = self.carry_out(plan).await;
        // An undone rename leaves no folder at the target. One that was there before stays.
        if done.is_err()
            && let Ok(folder) = NoteFolder::of(&from)
            && attachments.first().is_some_and(|step| step.from == folder)
        {
            self.tidy(&repo_id, &to, &attachments).await;
        }
        // Done or undone, there is nothing left to finish.
        let cleared = self.journal.clear(&repo_id);
        if let Err(e) = &cleared {
            curia::warn!("could not remove the rename journal", {
                "repo_id": repo_id.as_str(),
                "error": e.to_string(),
            });
        }
        done?;
        self.read_notes.moved(&repo_id, &from, &to).await;
        for step in &attachments {
            self.read_notes.moved(&repo_id, &step.from, &step.to).await;
        }
        // After the journal, because a second move would remove what the first one moved.
        if cleared.is_ok() {
            self.move_storage(&repo_id, &from, &to).await;
        }
        Ok(preview)
    }

    // Finishes the rename that the app did not get to end.
    pub async fn recover(&self, repo_id: &str) -> Result<(), anyhow::Error> {
        let _held = self.journal.hold(repo_id).await;
        self.finish(repo_id).await
    }

    // Records a rename as under way. `apply` does this before it moves anything.
    pub fn record(&self, plan: &RenamePlan) -> Result<(), anyhow::Error> {
        self.journal.write(plan)
    }

    async fn carry_out(&self, plan: RenamePlan) -> Result<(), anyhow::Error> {
        let repo_id = plan.repo_id.as_str();
        self.files
            .rename(repo_id, plan.from.clone(), plan.to.clone())
            .await?;

        let mut moved = Vec::new();
        for step in &plan.attachments {
            let done = self
                .files
                .rename(repo_id, step.from.clone(), step.to.clone())
                .await;
            if let Err(e) = done {
                let failure = format!("{}: {e}", step.from);
                return Err(self
                    .undo(repo_id, Vec::new(), moved, plan.from, plan.to, failure)
                    .await);
            }
            moved.push(step.clone());
        }

        let mut written = Vec::new();
        for note in plan.notes {
            let path = note.path.clone();
            match self.write(repo_id, note).await {
                Ok(undo) => written.push(undo),
                Err(e) => {
                    let failure = format!("{path}: {e}");
                    return Err(self
                        .undo(repo_id, written, moved, plan.from, plan.to, failure)
                        .await);
                }
            }
        }
        // Last, so that nothing after it can fail and leave it moved.
        if let Err(e) = self.move_items(repo_id, &plan.from, &plan.to).await {
            return Err(self
                .undo(repo_id, written, moved, plan.from, plan.to, e.to_string())
                .await);
        }
        self.tidy(repo_id, &plan.from, &plan.attachments).await;
        Ok(())
    }

    // The caller holds the journal of the repo.
    async fn finish(&self, repo_id: &str) -> Result<(), anyhow::Error> {
        let plan = match self.journal.read(repo_id) {
            Ok(Some(plan)) => plan,
            Ok(None) => return Ok(()),
            Err(e) => {
                curia::warn!("a rename journal cannot be read", {
                    "repo_id": repo_id,
                    "error": e.to_string(),
                });
                return self.journal.clear(repo_id);
            }
        };
        let root = self.repos.root(repo_id)?;
        // A repo that is away for now keeps its journal.
        if !root.is_dir() {
            return Ok(());
        }
        let real_root = fs::canonicalize(&root)?;
        let is_at = |path: &RepoPath| RepoIndex::is_stored(&real_root, &root, path.as_str());
        // With the old name still there, nothing was moved, so nothing is left to do.
        if is_at(&plan.to) && !is_at(&plan.from) {
            for step in &plan.attachments {
                if is_at(&step.from) && !is_at(&step.to) {
                    self.files
                        .rename(repo_id, step.from.clone(), step.to.clone())
                        .await?;
                }
            }
            self.tidy(repo_id, &plan.from, &plan.attachments).await;
            let mut paths = vec![plan.from.to_string(), plan.to.to_string()];
            paths.extend(plan.notes.iter().map(|note| note.path.to_string()));
            let notes = plan.notes;
            self.repos
                .on_disk(repo_id, move |repo| {
                    for note in &notes {
                        Self::write_again(&repo, note)?;
                    }
                    Ok(())
                })
                .await?;
            self.move_items(repo_id, &plan.from, &plan.to).await?;
            self.changed(repo_id, paths);
            self.journal.clear(repo_id)?;
            self.read_notes.moved(repo_id, &plan.from, &plan.to).await;
            for step in &plan.attachments {
                self.read_notes.moved(repo_id, &step.from, &step.to).await;
            }
            self.move_storage(repo_id, &plan.from, &plan.to).await;
            return Ok(());
        }
        self.journal.clear(repo_id)
    }

    // A note that changed since the rename was planned is left as it is.
    fn write_again(repo: &OpenRepo, note: &NoteRewrite) -> Result<(), anyhow::Error> {
        let file = repo.guard.target(&note.path)?;
        let old = match FileRetry::read(&file) {
            Ok(old) => old,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(FileRetry::explain(e)),
        };
        if SourceText::version_of(&old) != note.version {
            return Ok(());
        }
        let Some(source) = SourceText::decode(&old) else {
            return Ok(());
        };
        let new = source.apply(&note.edits)?;
        repo.writing(&[&note.path], || {
            AtomicFile::replace(&file, &new, &note.version)
        })?;
        Ok(())
    }

    // The new link texts of one note.
    fn edits(retarget: &Retarget, note: &str, text: &str) -> Result<Vec<TextEdit>, anyhow::Error> {
        let mut edits = Vec::new();
        for link in NoteParser::parse(text) {
            if let Some(insert) = retarget.target(note, &link, text)? {
                let before = &text[link.span.start..link.target_span.start];
                let start = link.start + before.encode_utf16().count() as u32;
                let written = &text[link.target_span.clone()];
                edits.push(TextEdit {
                    from: start,
                    to: start + written.encode_utf16().count() as u32,
                    insert,
                });
            }
        }
        // A link around a picture starts first, but its address comes after the one inside.
        edits.sort_by_key(|edit| edit.from);
        Ok(edits)
    }

    // Removes what is left empty of the attachments folder of the note `note`.
    async fn tidy(&self, repo_id: &str, note: &RepoPath, moved: &[EntryMove]) {
        if moved.is_empty() {
            return;
        }
        let Ok(folder) = NoteFolder::of(note) else {
            return;
        };
        // With the write lock, so that no folder goes while a file is put into it.
        let pruned = self
            .repos
            .on_disk(repo_id, move |repo| {
                NoteFolder::prune(repo.guard.root(), &folder);
                Ok(())
            })
            .await;
        if let Err(e) = pruned {
            curia::warn!("an empty folder stays", { "repo_id": repo_id, "error": e.to_string() });
        }
    }

    // Puts the notes and the old name back, and gives the error to report.
    async fn undo(
        &self,
        repo_id: &str,
        written: Vec<(RepoPath, PathBuf, Vec<u8>, String)>,
        moved: Vec<EntryMove>,
        from: RepoPath,
        to: RepoPath,
        failure: String,
    ) -> anyhow::Error {
        let mut problems = self.put_back(repo_id, written).await;
        // The note goes back last: while it has the new name, the next start still finishes.
        for step in moved.iter().rev() {
            let back = self
                .files
                .rename(repo_id, step.to.clone(), step.from.clone())
                .await;
            if let Err(back) = back {
                problems.push(format!("{} could not come back: {back}", step.from));
            }
        }
        if let Err(back) = self.files.rename(repo_id, to, from).await {
            problems.push(format!("the old name could not come back: {back}"));
        }
        if problems.is_empty() {
            anyhow::anyhow!("nothing was renamed: {failure}")
        } else {
            anyhow::anyhow!("the rename stopped: {failure}; {}", problems.join("; "))
        }
    }

    // Takes along what the files of Folium in the repo say about the entry: all of it, or none.
    async fn move_items(
        &self,
        repo_id: &str,
        from: &RepoPath,
        to: &RepoPath,
    ) -> Result<(), anyhow::Error> {
        let (old, new) = (from.clone(), to.clone());
        let layout = self
            .repos
            .on_disk(repo_id, move |repo| LayoutFile::new(repo).moved(&old, &new))
            .await
            .map_err(|e| anyhow::anyhow!("{}: {e}", LayoutFile::PATH))?;
        if layout {
            self.changed(repo_id, vec![LayoutFile::PATH.to_string()]);
        }

        let (old, new) = (from.clone(), to.clone());
        let look = self
            .repos
            .on_disk(repo_id, move |repo| LookFile::new(repo).moved(&old, &new))
            .await;
        match look {
            Ok(true) => self.changed(repo_id, vec![LookFile::PATH.to_string()]),
            Ok(false) => {}
            Err(e) => {
                let mut failure = format!("{}: {e}", LookFile::PATH);
                if layout {
                    let (old, new) = (from.clone(), to.clone());
                    let back = self
                        .repos
                        .on_disk(repo_id, move |repo| LayoutFile::new(repo).moved(&new, &old))
                        .await;
                    match back {
                        Ok(_) => self.changed(repo_id, vec![LayoutFile::PATH.to_string()]),
                        Err(back) => failure.push_str(&format!("; {}: {back}", LayoutFile::PATH)),
                    }
                }
                anyhow::bail!(failure);
            }
        }
        Ok(())
    }

    // The stored data of artifacts is app data, so a failure leaves the rename as it is.
    async fn move_storage(&self, repo_id: &str, from: &RepoPath, to: &RepoPath) {
        let storage = self.storage.clone();
        let (id, from, to) = (repo_id.to_string(), from.clone(), to.clone());
        let moved = tokio::task::spawn_blocking(move || storage.moved(&id, &from, &to))
            .await
            .unwrap_or_else(|e| Err(e.into()));
        if let Err(e) = moved {
            curia::warn!("the storage of a moved artifact stays at the old path", {
                "repo_id": repo_id,
                "error": e.to_string(),
            });
        }
    }

    fn changed(&self, repo_id: &str, paths: Vec<String>) {
        self.events.publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: repo_id.to_string(),
            paths,
            source: ChangeSource::Action,
        }));
    }

    // Gives the path, the old bytes and the new version, to undo the write with.
    async fn write(
        &self,
        repo_id: &str,
        note: NoteRewrite,
    ) -> Result<(RepoPath, PathBuf, Vec<u8>, String), anyhow::Error> {
        let file = self.files.absolute(repo_id, note.path.clone()).await?;
        let source = file.clone();
        let old = tokio::task::spawn_blocking(move || FileRetry::read(&source))
            .await?
            .map_err(FileRetry::explain)?;
        if SourceText::version_of(&old) != note.version {
            anyhow::bail!("the note changed in the meantime");
        }
        let request = SaveRequest {
            path: note.path.clone(),
            base_version: note.version,
            edits: note.edits,
        };
        match self.files.save(repo_id, request).await? {
            SaveOutcome::Saved { version, .. } => Ok((note.path, file, old, version)),
            SaveOutcome::DiskChanged { .. } => anyhow::bail!("the note changed in the meantime"),
            SaveOutcome::Missing => anyhow::bail!("the file is not there any more"),
        }
    }

    // Puts the old bytes back where nobody changed the note since. Gives what it could not do.
    async fn put_back(
        &self,
        repo_id: &str,
        written: Vec<(RepoPath, PathBuf, Vec<u8>, String)>,
    ) -> Vec<String> {
        if written.is_empty() {
            return Vec::new();
        }
        let paths: Vec<String> = written.iter().map(|(path, ..)| path.to_string()).collect();
        let problems = self
            .repos
            .on_disk(repo_id, move |repo| {
                Ok(written
                    .into_iter()
                    .filter_map(|(path, file, old, version)| {
                        match repo.writing(&[&path], || AtomicFile::replace(&file, &old, &version))
                        {
                            Ok(true) => None,
                            Ok(false) => Some(format!("{path} changed and keeps the new link")),
                            Err(e) => Some(format!("{path} keeps the new link: {e}")),
                        }
                    })
                    .collect())
            })
            .await
            .unwrap_or_else(|e| vec![e.to_string()]);
        self.changed(repo_id, paths);
        problems
    }
}
