use std::fs;
use std::path::Path;

use common::request::AddFileRequest;
use common::structs::{Attachment, EntryKind, RepoPath};

use super::{AtomicFile, EntryMover, FileRetry, FreeName, NoteFolder, OpenRepo, TreeBuilder};
use crate::services::links::{FileSet, LinkAddress, NameClaim, RepoIndex};

// New, renamed and copied entries of one repo. Nothing here takes the place of another entry.
pub struct EntryStore {
    repo: OpenRepo,
}

impl EntryStore {
    pub fn new(repo: OpenRepo) -> Self {
        Self { repo }
    }

    pub fn create_note(
        &self,
        folder: Option<&RepoPath>,
        name: &str,
        text: &str,
    ) -> Result<RepoPath, anyhow::Error> {
        let name = if name.to_ascii_lowercase().ends_with(".md") {
            name.to_string()
        } else {
            format!("{name}.md")
        };
        Self::check_name(&name)?;
        for candidate in FreeName::file(&name).candidates() {
            let path = Self::child(folder, &candidate)?;
            let file = self.repo.guard.entry(&path)?;
            let made = self.repo.writing(&[&path], || {
                if let Some(parent) = file.parent() {
                    fs::create_dir_all(parent)?;
                }
                AtomicFile::create(&file, text.as_bytes())
            })?;
            if made {
                return Ok(path);
            }
        }
        anyhow::bail!("there is no free name")
    }

    pub fn create_folder(
        &self,
        folder: Option<&RepoPath>,
        name: &str,
    ) -> Result<RepoPath, anyhow::Error> {
        Self::check_name(name)?;
        self.new_folder(folder, name)
    }

    // A folder from outside the repo keeps its name as far as every system can make it.
    pub fn add_folder(
        &self,
        folder: Option<&RepoPath>,
        name: &str,
    ) -> Result<RepoPath, anyhow::Error> {
        self.new_folder(folder, &Self::outside_name(name)?)
    }

    fn new_folder(&self, folder: Option<&RepoPath>, name: &str) -> Result<RepoPath, anyhow::Error> {
        for candidate in FreeName::folder(name).candidates() {
            let path = Self::child(folder, &candidate)?;
            let target = self.repo.guard.entry(&path)?;
            if target.symlink_metadata().is_ok() {
                continue;
            }
            self.repo
                .writing(&[&path], || Ok(fs::create_dir_all(&target)?))?;
            return Ok(path);
        }
        anyhow::bail!("there is no free name")
    }

    // Saves a file that is added to a note: a page or a note beside it, any other file in the
    // attachments folder of the note. A name that a link of the repo needs gets a number. In the
    // attachments folder the same bytes are kept once.
    pub fn add_attachment(
        &self,
        note: &RepoPath,
        name: &str,
        bytes: &[u8],
        index: Option<&RepoIndex>,
    ) -> Result<Attachment, anyhow::Error> {
        let name = Self::attachment_name(name)?;
        let kind = TreeBuilder::kind(&name);
        // Folium runs no page and lists no note from the hidden folder of the attachments.
        let beside = matches!(kind, EntryKind::Note | EntryKind::Artifact);
        let folder = if beside {
            note.parent()
        } else {
            Some(NoteFolder::of(note)?)
        };
        let root = self.repo.guard.root();
        let files = RepoIndex::linkable(root)?;
        for candidate in FreeName::file(&name).candidates() {
            let path = Self::child(folder.as_ref(), &candidate)?;
            let file = self.repo.guard.entry(&path)?;
            if !files.contains(path.as_str()) && NameClaim::taken(index, &files, path.as_str()) {
                continue;
            }
            let kept = self.repo.writing(&[&path], || {
                if let Some(parent) = file.parent() {
                    fs::create_dir_all(parent)?;
                }
                Ok(AtomicFile::create(&file, bytes)?
                    || (!beside && fs::read(&file).is_ok_and(|old| old == bytes)))
            });
            match kept {
                Ok(true) => {
                    let path = Self::stored(root, &file, path);
                    let insert = LinkAddress::link(note.as_str(), &path);
                    return Ok(Attachment { path, insert });
                }
                Ok(false) => {}
                Err(e) => {
                    if let Some(folder) = folder.as_ref().filter(|_| !beside) {
                        NoteFolder::prune(root, folder);
                    }
                    return Err(e);
                }
            }
        }
        anyhow::bail!("there is no free name")
    }

    // The path with the spelling that the disk has, which can differ in case from the one that
    // was asked for.
    fn stored(root: &Path, file: &Path, asked: RepoPath) -> String {
        let real = fs::canonicalize(file).ok().zip(fs::canonicalize(root).ok());
        real.and_then(|(file, root)| {
            let relative = file.strip_prefix(root).ok()?.to_str()?.replace('\\', "/");
            (FileSet::loose(&relative) == FileSet::loose(asked.as_str())).then_some(relative)
        })
        .unwrap_or_else(|| asked.to_string())
    }

    // Saves a file from outside the repo. The folders that it needs are made. A page or a note in
    // a hidden folder would never show, so such a folder is refused.
    pub fn add_file(
        &self,
        request: &AddFileRequest,
        bytes: &[u8],
    ) -> Result<RepoPath, anyhow::Error> {
        let mut folder = request.folder.clone();
        if folder
            .as_ref()
            .is_some_and(|folder| folder.as_str().split('/').any(|part| part.starts_with('.')))
        {
            anyhow::bail!("a hidden folder takes no files");
        }
        for part in &request.within {
            folder = Some(Self::child(folder.as_ref(), &Self::outside_name(part)?)?);
        }
        for candidate in FreeName::file(&Self::outside_name(&request.name)?).candidates() {
            let path = Self::child(folder.as_ref(), &candidate)?;
            let file = self.repo.guard.entry(&path)?;
            let ((), made) = self.repo.writing_if(&[&path], || {
                if let Some(parent) = file.parent() {
                    fs::create_dir_all(parent)?;
                }
                Ok(((), AtomicFile::create(&file, bytes)?))
            })?;
            if made {
                return Ok(path);
            }
        }
        anyhow::bail!("there is no free name")
    }

    pub fn rename(&self, from: &RepoPath, to: &RepoPath) -> Result<(), anyhow::Error> {
        let source = self.movable(from)?;
        let target = self.repo.guard.entry(to)?;
        if to.as_str().starts_with(&format!("{from}/")) {
            anyhow::bail!("a folder cannot move into itself");
        }
        // Only the new parts must be names that every system can make.
        RepoPath::new(to.file_name())?.check_portable()?;
        let mut folder = to.parent();
        while let Some(parent) = folder {
            if !parent.to_path(self.repo.guard.root()).is_dir() {
                RepoPath::new(parent.file_name())?.check_portable()?;
            }
            folder = parent.parent();
        }

        self.repo.writing(&[from, to], || {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            EntryMover::move_entry(&source, &target)
        })
    }

    pub fn duplicate(&self, path: &RepoPath) -> Result<RepoPath, anyhow::Error> {
        let source = self.movable(path)?;
        let folder = path.parent();
        let names = if source.is_dir() {
            FreeName::folder(path.file_name())
        } else {
            FreeName::file(path.file_name())
        };
        for candidate in names.candidates() {
            let copy = Self::child(folder.as_ref(), &candidate)?;
            let target = self.repo.guard.entry(&copy)?;
            if target.symlink_metadata().is_ok() {
                continue;
            }
            self.repo.writing(&[&copy], || {
                if source.is_dir() {
                    return EntryMover::copy(&source, &target);
                }
                let bytes = FileRetry::read(&source).map_err(FileRetry::explain)?;
                if AtomicFile::create(&target, &bytes)? {
                    Ok(())
                } else {
                    anyhow::bail!("an entry with that name is there already")
                }
            })?;
            return Ok(copy);
        }
        anyhow::bail!("there is no free name")
    }

    // An entry that exists and is not itself a link.
    fn movable(&self, path: &RepoPath) -> Result<std::path::PathBuf, anyhow::Error> {
        let entry = self.repo.guard.entry(path)?;
        if entry.symlink_metadata()?.is_symlink() {
            anyhow::bail!("this is a link; change it outside Folium");
        }
        Ok(entry)
    }

    fn child(folder: Option<&RepoPath>, name: &str) -> Result<RepoPath, anyhow::Error> {
        Ok(match folder {
            Some(folder) => folder.join(name)?,
            None => RepoPath::new(name)?,
        })
    }

    // A new name is one part that every system can make and that the tree shows.
    fn check_name(name: &str) -> Result<(), anyhow::Error> {
        if name.contains('/') || name.starts_with('.') {
            anyhow::bail!("a name cannot hold / or start with a dot");
        }
        RepoPath::new(name)?.check_portable()?;
        Ok(())
    }

    // One part of a path of another program. The tree shows no name that starts with a dot.
    fn outside_name(raw: &str) -> Result<String, anyhow::Error> {
        if raw.starts_with('.') || raw.contains(['/', '\\']) {
            anyhow::bail!("a name cannot hold a slash or start with a dot");
        }
        Self::attachment_name(raw)
    }

    // A name that a file system takes and that `[[name]]` can hold.
    fn attachment_name(raw: &str) -> Result<String, anyhow::Error> {
        let last = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
        let clean: String = last
            .chars()
            .map(|character| match character {
                '<' | '>' | ':' | '"' | '|' | '?' | '*' | '[' | ']' | '#' | '^' => '-',
                control if control.is_control() => '-',
                other => other,
            })
            .collect();
        let clean = clean.trim_start_matches('.').trim_end_matches([' ', '.']);
        let name = if clean.is_empty() { "file" } else { clean };
        if RepoPath::new(name)
            .and_then(|path| path.check_portable())
            .is_ok()
        {
            return Ok(name.to_string());
        }
        let renamed = format!("_{name}");
        RepoPath::new(&renamed)?.check_portable()?;
        Ok(renamed)
    }
}
