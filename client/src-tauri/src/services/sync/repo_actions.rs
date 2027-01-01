use std::fs;
use std::path::PathBuf;

use common::errors::SyncError;
use common::structs::sync::backend::FileHistory;
use common::structs::{
    AppEvent, ChangeSource, HiddenGroup, HistoryChange, HistoryEntry, NoteDates, NoteVersions,
    RepoChanged, RepoPath, VersionPlace, VersionText,
};
use common::traits::SyncBackend;

use super::SyncBackendType;
use super::ignore_exception::IgnoreException;
use super::repo_files::RepoFiles;
use super::sync_context::SyncContext;
use crate::services::files::{Stamp, VersionDiff};
use std::collections::BTreeMap;

// What the person asks of one repo outside a sync: hidden notes and past versions.
pub(crate) struct RepoActions<'a> {
    context: &'a SyncContext,
    repo_id: &'a str,
}

impl<'a> RepoActions<'a> {
    // Every name a note or a page can have.
    const NOTES: [&'static str; 3] = ["*.[mM][dD]", "*.[hH][tT][mM]", "*.[hH][tT][mM][lL]"];

    pub fn new(context: &'a SyncContext, repo_id: &'a str) -> Self {
        Self { context, repo_id }
    }

    pub async fn hidden(&self) -> Result<Vec<HiddenGroup>, anyhow::Error> {
        self.with_backend(|backend| Ok(backend.hidden()?)).await
    }

    pub async fn history(&self) -> Result<Vec<HistoryEntry>, anyhow::Error> {
        self.with_backend(|backend| Ok(backend.history(RepoFiles::HISTORY)?))
            .await
    }

    // As `note_dates`, it takes no lock.
    pub async fn history_change(
        &self,
        entry_id: &str,
        path: RepoPath,
    ) -> Result<HistoryChange, anyhow::Error> {
        let (id, wanted) = (entry_id.to_string(), path.clone());
        let (before, text) = self
            .with_backend(move |backend| {
                let found = backend.change_contents(&id, &wanted).map_err(|e| match e {
                    SyncError::NotFound => {
                        anyhow::anyhow!("This change of the file was not found.")
                    }
                    e => e.into(),
                })?;
                let text = found.note.map(|note| {
                    let after = String::from_utf8_lossy(&note.after);
                    let before = note.before.as_deref().map(String::from_utf8_lossy);
                    let parts = VersionDiff::parts(before.as_deref().unwrap_or(""), &after);
                    VersionText { parts }
                });
                Ok((found.before, text))
            })
            .await?;
        let file = self
            .context
            .files
            .absolute(self.repo_id, path.clone())
            .await?;
        Ok(HistoryChange {
            before,
            after: VersionPlace {
                id: entry_id.to_string(),
                path: path.to_string(),
            },
            text,
            present: file.symlink_metadata().is_ok_and(|found| found.is_file()),
        })
    }

    // It waits for no sync: the write lock of the repo is not taken.
    pub async fn note_dates(&self, path: RepoPath) -> Result<NoteDates, anyhow::Error> {
        let file = self
            .context
            .files
            .absolute(self.repo_id, path.clone())
            .await?;
        let key = (self.repo_id.to_string(), path.clone());
        let known = self.context.histories.get(&key);
        let (history, modified_ms) = self
            .with_backend(move |backend| {
                let modified_ms = Stamp::millis(&fs::metadata(&file)?);
                Ok((backend.file_history(&path, known.as_ref())?, modified_ms))
            })
            .await?;
        self.context.histories.insert(key, history.clone());
        Ok(Self::dates(&history, modified_ms))
    }

    // As `note_dates`, it takes no lock.
    pub async fn versions(
        &self,
        path: RepoPath,
        limit: usize,
    ) -> Result<NoteVersions, anyhow::Error> {
        self.with_backend(move |backend| Ok(backend.versions(&path, limit)?))
            .await
    }

    // As `note_dates`, it takes no lock.
    pub async fn version(
        &self,
        path: RepoPath,
        id: Option<String>,
        since: Option<VersionPlace>,
    ) -> Result<VersionText, anyhow::Error> {
        self.with_backend(move |backend| {
            let found = backend.version_contents(&path, id.as_deref(), since.as_ref())?;
            let after = String::from_utf8_lossy(&found.after);
            let before = found.before.as_deref().map(String::from_utf8_lossy);
            let parts = VersionDiff::parts(before.as_ref().unwrap_or(&after), &after);
            Ok(VersionText { parts })
        })
        .await
    }

    // A clone writes every file anew, so the time of a file can be later than its last change.
    fn dates(history: &FileHistory, modified_ms: u64) -> NoteDates {
        let updated_ms = match history.last_ms {
            Some(last_ms) if !history.dirty => last_ms.min(modified_ms),
            _ => modified_ms,
        };
        NoteDates {
            created_ms: history.first_ms,
            committed: history.last_ms.is_some(),
            updated_ms,
        }
    }

    pub async fn keep_hidden(&self, folder: Option<RepoPath>) -> Result<(), anyhow::Error> {
        let lock = self.context.repos.write_lock(self.repo_id);
        let held = lock.lock_owned().await;
        let folder = folder.map_or_else(String::new, |folder| folder.to_string());
        let exception = IgnoreException::new(
            self.repo_id.to_string(),
            self.root()?,
            self.context.repos.disk(),
        );
        let changed = self
            .with_backend(move |backend| {
                let _held = held;
                if !backend.hidden()?.iter().any(|g| g.folder == folder) {
                    return Ok(Vec::new());
                }
                let patterns = Self::NOTES.map(str::to_string).to_vec();
                exception.add(&BTreeMap::from([(folder, patterns)]))
            })
            .await?;
        self.changed(changed);
        Ok(())
    }

    // Writes the version of `entry_id`, or the one before when that entry deleted the file.
    // What the file holds now goes to the trash first.
    pub async fn restore_version(
        &self,
        entry_id: &str,
        path: RepoPath,
    ) -> Result<(), anyhow::Error> {
        let (id, wanted) = (entry_id.to_string(), path.clone());
        let content = self
            .with_backend(move |backend| {
                let entries = backend.history(RepoFiles::HISTORY)?;
                let found = match entries.iter().position(|entry| entry.id == id) {
                    Some(at) => RepoFiles::version(backend, &entries[at..], &wanted),
                    None => backend.file_at(&id, &wanted).ok(),
                };
                found.ok_or_else(|| anyhow::anyhow!("that version of the file was not found"))
            })
            .await?;

        let file = self
            .context
            .files
            .absolute(self.repo_id, path.clone())
            .await?;
        if file.symlink_metadata().is_ok() {
            if fs::read(&file).is_ok_and(|now| now == content) {
                return Ok(());
            }
            self.context.trash.add(self.repo_id, path.clone()).await?;
        }
        let lock = self.context.repos.write_lock(self.repo_id);
        let held = lock.lock_owned().await;
        let files = RepoFiles::new(
            self.repo_id.to_string(),
            self.root()?,
            self.context.repos.disk(),
        );
        let target = path.clone();
        let written = tokio::task::spawn_blocking(move || {
            let _held = held;
            files.create(&target, &content)
        })
        .await??;
        if !written {
            anyhow::bail!("another program made a file with that name; try again");
        }
        self.changed(vec![path.to_string()]);
        Ok(())
    }

    fn root(&self) -> Result<PathBuf, anyhow::Error> {
        self.context.repos.root(self.repo_id)
    }

    fn changed(&self, paths: Vec<String>) {
        if !paths.is_empty() {
            self.context
                .events
                .publish(AppEvent::RepoChanged(RepoChanged {
                    repo_id: self.repo_id.to_string(),
                    paths,
                    source: ChangeSource::Action,
                }));
        }
    }

    async fn with_backend<T: Send + 'static>(
        &self,
        action: impl FnOnce(&mut SyncBackendType) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let root = self.root()?;
        tokio::task::spawn_blocking(move || action(&mut SyncBackendType::open(&root)?)).await?
    }
}
