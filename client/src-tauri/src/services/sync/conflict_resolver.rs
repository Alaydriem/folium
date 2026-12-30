use common::request::SaveRequest;
use common::response::SaveOutcome;
use common::structs::{ConflictAnswer, RepoPath, SyncState};

use super::sync_context::SyncContext;
use super::union_text::UnionText;
use crate::services::files::TextDiff;

// Carries out the answer to a conflict. Each text that goes, goes to the trash.
pub(crate) struct ConflictResolver<'a> {
    context: &'a SyncContext,
    repo_id: &'a str,
}

impl<'a> ConflictResolver<'a> {
    pub fn new(context: &'a SyncContext, repo_id: &'a str) -> Self {
        Self { context, repo_id }
    }

    pub async fn answer(
        &self,
        path: RepoPath,
        answer: ConflictAnswer,
    ) -> Result<SyncState, anyhow::Error> {
        let slot = self.context.slot(self.repo_id);
        let _gate = slot.gate.lock().await;
        let repo = self.context.repos.get(self.repo_id).await?;
        let mut record = self.context.store.load(self.repo_id);
        let found = record
            .conflicts
            .iter()
            .position(|conflict| conflict.path == path.as_str());
        let Some(found) = found.filter(|_| repo.settings.sync_on) else {
            return Ok(self.context.publish(&repo));
        };
        let copy = RepoPath::new(&record.conflicts[found].other_path)?;
        if self.exists(&copy).await? {
            match answer {
                ConflictAnswer::Mine => {
                    self.context.files.delete(self.repo_id, copy).await?;
                }
                ConflictAnswer::Other => self.take_other(path, copy).await?,
                ConflictAnswer::Both => self.join(path, copy).await?,
            }
        }
        record.conflicts.remove(found);
        self.context.store.save(self.repo_id, &record);
        Ok(self.context.publish(&repo))
    }

    async fn exists(&self, path: &RepoPath) -> Result<bool, anyhow::Error> {
        let file = self
            .context
            .files
            .absolute(self.repo_id, path.clone())
            .await?;
        Ok(file.is_file())
    }

    async fn take_other(&self, path: RepoPath, copy: RepoPath) -> Result<(), anyhow::Error> {
        if self.exists(&path).await? {
            self.context
                .files
                .delete(self.repo_id, path.clone())
                .await?;
        }
        self.context.files.rename(self.repo_id, copy, path).await
    }

    // The note gets the lines of both. A file that is not text cannot be joined, so both
    // files stay as they are.
    async fn join(&self, path: RepoPath, copy: RepoPath) -> Result<(), anyhow::Error> {
        if !self.exists(&path).await? {
            return self.context.files.rename(self.repo_id, copy, path).await;
        }
        let files = &self.context.files;
        let mine = files.open_whole(self.repo_id, path.clone()).await?;
        let other = files.open_whole(self.repo_id, copy.clone()).await?;
        let not_text = |text: &str| text.contains('\0');
        if mine.read_only.is_some()
            || other.read_only.is_some()
            || not_text(&mine.text)
            || not_text(&other.text)
        {
            return Ok(());
        }
        let joined = UnionText::join(&mine.text, &other.text);
        let request = SaveRequest {
            path,
            base_version: mine.version,
            edits: TextDiff::edits(&mine.text, &joined),
        };
        match files.save(self.repo_id, request).await? {
            SaveOutcome::Saved { .. } => {
                files.delete(self.repo_id, copy).await?;
                Ok(())
            }
            SaveOutcome::DiskChanged { .. } => {
                anyhow::bail!("the note changed just now; choose again")
            }
            SaveOutcome::Missing => anyhow::bail!("the file is not there any more"),
        }
    }
}
