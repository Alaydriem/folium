use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use common::structs::{AppEvent, BroughtBack, ChangeSource, RepoChanged, RepoPath};
use common::traits::SyncBackend;
use tauri_plugin_curia::curia;

use super::SyncBackendType;
use super::sync_context::SyncContext;
use crate::services::files::{AtomicFile, FileRetry, OpenRepo, PathGuard, SourceText};
use crate::services::trash::TrashService;

// Writes an older version of a note back as the note, and undoes that. The text that is replaced
// is in the trash before the note changes. Each call holds the write lock of the repo from the
// read of the note to its change.
pub(crate) struct VersionKeeper<'a> {
    context: &'a SyncContext,
    repo_id: &'a str,
}

impl<'a> VersionKeeper<'a> {
    // A second read covers a program that wrote the note between the read and the write.
    const TRIES: u32 = 2;

    pub fn new(context: &'a SyncContext, repo_id: &'a str) -> Self {
        Self { context, repo_id }
    }

    pub async fn bring_back(
        &self,
        path: RepoPath,
        id: String,
        version_path: RepoPath,
    ) -> Result<BroughtBack, anyhow::Error> {
        let trash_id = self
            .locked(path, id, version_path, |open, trash, path, content| {
                Self::put(open, trash, path, content)
            })
            .await?;
        Ok(BroughtBack { trash_id })
    }

    // False when the note does not hold the version any more, or the item is gone.
    pub async fn undo(
        &self,
        path: RepoPath,
        id: String,
        version_path: RepoPath,
        trash_id: String,
    ) -> Result<bool, anyhow::Error> {
        self.locked(path, id, version_path, move |open, trash, path, content| {
            let undone = Self::give_back(open, trash, path, content, &trash_id)?;
            Ok((undone, undone))
        })
        .await
    }

    // Runs `work` on the bytes of the version, on a thread that may block, with the write lock of
    // the repo. The bool of its answer tells whether the note was written.
    async fn locked<T: Send + 'static>(
        &self,
        path: RepoPath,
        id: String,
        version_path: RepoPath,
        work: impl FnOnce(
            &OpenRepo,
            &TrashService,
            &RepoPath,
            &[u8],
        ) -> Result<(T, bool), anyhow::Error>
        + Send
        + 'static,
    ) -> Result<T, anyhow::Error> {
        let held = self
            .context
            .repos
            .write_lock(self.repo_id)
            .lock_owned()
            .await;
        let root: PathBuf = self.context.repos.root(self.repo_id)?;
        let disk = self.context.repos.disk();
        let trash = self.context.trash.clone();
        let repo_id = self.repo_id.to_string();
        let note = path.clone();
        let (answer, wrote) = tokio::task::spawn_blocking(move || {
            let _held = held;
            let content = SyncBackendType::open(&root)?.file_at(&id, &version_path)?;
            let open = OpenRepo::new(repo_id, PathGuard::new(root)?, disk);
            work(&open, &trash, &note, &content)
        })
        .await??;
        if wrote {
            self.context
                .events
                .publish(AppEvent::RepoChanged(RepoChanged {
                    repo_id: self.repo_id.to_string(),
                    paths: vec![path.to_string()],
                    source: ChangeSource::Action,
                }));
        }
        Ok(answer)
    }

    // Gives the trash item of the replaced text, when a text was replaced.
    fn put(
        open: &OpenRepo,
        trash: &TrashService,
        path: &RepoPath,
        content: &[u8],
    ) -> Result<(Option<String>, bool), anyhow::Error> {
        let file = Self::file(open, path)?;
        for _ in 0..Self::TRIES {
            let Some(present) = Self::present(&file)? else {
                let (_, made) = open.writing_if(&[path], || {
                    if let Some(folder) = file.parent() {
                        fs::create_dir_all(folder)?;
                    }
                    let made = AtomicFile::create(&file, content)?;
                    Ok(((), made))
                })?;
                if made {
                    return Ok((None, true));
                }
                continue;
            };
            if present == content {
                return Ok((None, false));
            }
            Self::check_writable(&file)?;
            let item = trash.keep_copy(&open.id, path, &present)?;
            let swapped = Self::swap(open, path, &file, &present, content);
            if matches!(swapped, Ok(true)) {
                return Ok((Some(item.id), true));
            }
            // The note was not written, so the copy replaces nothing.
            Self::discard(open, trash, &item.id);
            swapped?;
        }
        anyhow::bail!("The note is changing right now. Try again.")
    }

    // The item goes last, so that its text is always in the note or in the trash.
    fn give_back(
        open: &OpenRepo,
        trash: &TrashService,
        path: &RepoPath,
        content: &[u8],
        trash_id: &str,
    ) -> Result<bool, anyhow::Error> {
        let file = Self::file(open, path)?;
        if Self::present(&file)?.as_deref() != Some(content) {
            return Ok(false);
        }
        Self::check_writable(&file)?;
        let Some(kept) = trash.read_copy(&open.id, trash_id, path)? else {
            return Ok(false);
        };
        if !Self::swap(open, path, &file, content, &kept)? {
            return Ok(false);
        }
        Self::discard(open, trash, trash_id);
        Ok(true)
    }

    // A link is refused, so that no file is written that the person did not open.
    fn file(open: &OpenRepo, path: &RepoPath) -> Result<PathBuf, anyhow::Error> {
        let file = open.guard.entry(path)?;
        if file
            .symlink_metadata()
            .is_ok_and(|metadata| metadata.is_symlink())
        {
            anyhow::bail!("this is a link; change it outside Folium");
        }
        Ok(file)
    }

    // None when there is no note.
    fn present(file: &Path) -> Result<Option<Vec<u8>>, anyhow::Error> {
        match FileRetry::read(file) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(FileRetry::explain(e)),
        }
    }

    // Before the copy, so that a note that cannot be written leaves nothing in the trash.
    fn check_writable(file: &Path) -> Result<(), anyhow::Error> {
        if fs::metadata(file)?.permissions().readonly() {
            anyhow::bail!("the file is read-only");
        }
        Ok(())
    }

    // Writes `new` only while the note still holds `old`.
    fn swap(
        open: &OpenRepo,
        path: &RepoPath,
        file: &Path,
        old: &[u8],
        new: &[u8],
    ) -> Result<bool, anyhow::Error> {
        let (swapped, _) = open.writing_if(&[path], || {
            let swapped = AtomicFile::replace(file, new, &SourceText::version_of(old))?;
            Ok((swapped, swapped))
        })?;
        Ok(swapped)
    }

    // An item that cannot go stays in the trash, which loses nothing.
    fn discard(open: &OpenRepo, trash: &TrashService, item_id: &str) {
        if let Err(e) = trash.drop_copy(&open.id, item_id) {
            curia::warn!("a trash item stays", {
                "repo_id": open.id.as_str(),
                "error": e.to_string(),
            });
        }
    }
}
