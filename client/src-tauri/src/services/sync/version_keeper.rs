use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use common::structs::{
    AppEvent, BroughtBack, ChangeSource, OldTextBack, RepoChanged, RepoPath, VersionText,
};
use common::traits::SyncBackend;
use tauri_plugin_curia::curia;
use tokio::sync::OwnedMutexGuard;

use super::SyncBackendType;
use super::sync_context::SyncContext;
use crate::services::files::{AtomicFile, FileRetry, OpenRepo, PathGuard, SourceText, VersionDiff};
use crate::services::trash::TrashService;

// Writes an older text of a note back as the note, and undoes that: a version of the history, or
// the text that was last read. The text that is replaced is in the trash before the note changes.
// Each write holds the write lock of the repo from the read of the note to its change.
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
        let held = self.held().await;
        let (trash_id, wrote, _held) = self
            .locked(held, &path, move |root, open, trash, path| {
                let content = Self::version(root, &id, &version_path)?;
                Self::put(open, trash, path, &content, true)
            })
            .await?;
        self.tell(&path, wrote);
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
        let held = self.held().await;
        let (undone, wrote, _held) = self
            .locked(held, &path, move |root, open, trash, path| {
                let content = Self::version(root, &id, &version_path)?;
                let version = SourceText::version_of(&content);
                let undone = Self::give_back(open, trash, path, &version, &trash_id)?;
                Ok((undone, undone))
            })
            .await?;
        self.tell(&path, wrote);
        Ok(undone)
    }

    // The words that changed since the note was last read.
    pub async fn change_text(&self, path: RepoPath) -> Result<VersionText, anyhow::Error> {
        let Some(before) = self
            .context
            .read_notes
            .text(self.repo_id, path.clone())
            .await?
        else {
            anyhow::bail!("There is no earlier text of this note.");
        };
        let root = self.context.repos.root(self.repo_id)?;
        tokio::task::spawn_blocking(move || {
            let file = PathGuard::new(root)?.target(&path)?;
            let after = FileRetry::read(&file).map_err(FileRetry::explain)?;
            let parts = VersionDiff::parts(
                &String::from_utf8_lossy(&before),
                &String::from_utf8_lossy(&after),
            );
            Ok(VersionText { parts })
        })
        .await?
    }

    // Only a note that is there and has a mark, so that an old page cannot put an old text over a
    // newer one, and a deleted note stays deleted. The mark ends before the lock is let go.
    pub async fn bring_back_read(&self, path: RepoPath) -> Result<OldTextBack, anyhow::Error> {
        let held = self.held().await;
        let read_notes = &self.context.read_notes;
        let mark = read_notes.opened(self.repo_id, path.clone()).await?;
        let content = match mark {
            Some(_) => read_notes.text(self.repo_id, path.clone()).await?,
            None => None,
        };
        let Some(content) = content else {
            anyhow::bail!("This note has no change to take back.");
        };
        let version = SourceText::version_of(&content);
        let (trash_id, wrote, _held) = self
            .locked(held, &path, move |_, open, trash, path| {
                Self::put(open, trash, path, &content, false)
            })
            .await?;
        read_notes.left(self.repo_id, path.clone()).await;
        // The change of the other program is not in the file any more: no commit names it.
        read_notes
            .committed(self.repo_id, &[path.to_string()])
            .await;
        self.tell(&path, wrote);
        Ok(OldTextBack { trash_id, version })
    }

    // False when the note does not have `version` any more, or the item is gone. The person has
    // seen the text that comes back, so it counts as read.
    pub async fn undo_read(
        &self,
        path: RepoPath,
        version: String,
        trash_id: String,
    ) -> Result<bool, anyhow::Error> {
        let held = self.held().await;
        let (undone, wrote, _held) = self
            .locked(held, &path, move |_, open, trash, path| {
                let undone = Self::give_back(open, trash, path, &version, &trash_id)?;
                Ok((undone, undone))
            })
            .await?;
        if undone {
            self.context
                .read_notes
                .left(self.repo_id, path.clone())
                .await;
            self.context
                .read_notes
                .name_again(self.repo_id, &path)
                .await;
        }
        self.tell(&path, wrote);
        Ok(undone)
    }

    // The write lock of the repo.
    async fn held(&self) -> OwnedMutexGuard<()> {
        self.context
            .repos
            .write_lock(self.repo_id)
            .lock_owned()
            .await
    }

    // Runs `work` on a thread that may block, with the write lock of the repo, and gives the lock
    // back. The bool of its answer tells whether the note was written.
    async fn locked<T: Send + 'static>(
        &self,
        held: OwnedMutexGuard<()>,
        path: &RepoPath,
        work: impl FnOnce(
            &Path,
            &OpenRepo,
            &TrashService,
            &RepoPath,
        ) -> Result<(T, bool), anyhow::Error>
        + Send
        + 'static,
    ) -> Result<(T, bool, OwnedMutexGuard<()>), anyhow::Error> {
        let root: PathBuf = self.context.repos.root(self.repo_id)?;
        let disk = self.context.repos.disk();
        let trash = self.context.trash.clone();
        let repo_id = self.repo_id.to_string();
        let note = path.clone();
        tokio::task::spawn_blocking(move || {
            let open = OpenRepo::new(repo_id, PathGuard::new(root.clone())?, disk);
            let (answer, wrote) = work(&root, &open, &trash, &note)?;
            Ok((answer, wrote, held))
        })
        .await?
    }

    fn tell(&self, path: &RepoPath, wrote: bool) {
        if wrote {
            self.context
                .events
                .publish(AppEvent::RepoChanged(RepoChanged {
                    repo_id: self.repo_id.to_string(),
                    paths: vec![path.to_string()],
                    source: ChangeSource::Action,
                }));
        }
    }

    // The bytes of a version of the history.
    fn version(root: &Path, id: &str, path: &RepoPath) -> Result<Vec<u8>, anyhow::Error> {
        Ok(SyncBackendType::open(root)?.file_at(id, path)?)
    }

    // Gives the trash item of the replaced text, when a text was replaced. A note that is gone
    // is made only with `make`.
    fn put(
        open: &OpenRepo,
        trash: &TrashService,
        path: &RepoPath,
        content: &[u8],
        make: bool,
    ) -> Result<(Option<String>, bool), anyhow::Error> {
        let file = Self::file(open, path)?;
        for _ in 0..Self::TRIES {
            let Some(present) = Self::present(&file)? else {
                // Another program deleted it after the mark was read.
                if !make {
                    anyhow::bail!("This note has no change to take back.");
                }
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

    // Only while the note has `version`. The item goes last, so that its text is always in the
    // note or in the trash.
    fn give_back(
        open: &OpenRepo,
        trash: &TrashService,
        path: &RepoPath,
        version: &str,
        trash_id: &str,
    ) -> Result<bool, anyhow::Error> {
        let file = Self::file(open, path)?;
        let Some(present) =
            Self::present(&file)?.filter(|now| SourceText::version_of(now) == version)
        else {
            return Ok(false);
        };
        Self::check_writable(&file)?;
        let Some(kept) = trash.read_copy(&open.id, trash_id, path)? else {
            return Ok(false);
        };
        if !Self::swap(open, path, &file, &present, &kept)? {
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
