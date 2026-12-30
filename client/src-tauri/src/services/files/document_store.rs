use std::fs;
use std::io;
use std::path::Path;

use chrono::Local;
use common::request::{MergeRequest, SaveRequest};
use common::response::{MergeOutcome, SaveOutcome};
use common::structs::{Document, EntryKind, LineEnd, RepoPath};

use super::{
    AtomicFile, FileRetry, FreeName, OpenRepo, SourceText, Stamp, TextDiff, TextMerge, TextMerger,
    TreeBuilder,
};

// Open, save and merge of the notes of one repo.
pub struct DocumentStore {
    repo: OpenRepo,
}

impl DocumentStore {
    // How often a merge starts again when another program writes the file at the same moment.
    const MERGE_TRIES: u32 = 3;
    // In bytes. File systems take 255 for a whole name.
    const LONGEST_STEM: usize = 180;
    // In bytes: 5 MB. A note has no limit.
    const LARGEST_TEXT: u64 = 5 * 1024 * 1024;

    pub fn new(repo: OpenRepo) -> Self {
        Self { repo }
    }

    pub fn open(&self, path: &RepoPath) -> Result<Document, anyhow::Error> {
        let file = self.repo.guard.target(path)?;
        Self::refuse_large(path, &file)?;
        self.read(path, &file)
    }

    // For Folium's own work on a file that changed, which no size stops.
    pub fn open_whole(&self, path: &RepoPath) -> Result<Document, anyhow::Error> {
        let file = self.repo.guard.target(path)?;
        self.read(path, &file)
    }

    // With no limit of size: a file that grew while it was open still takes what was typed.
    fn read(&self, path: &RepoPath, file: &Path) -> Result<Document, anyhow::Error> {
        let bytes = FileRetry::read(file).map_err(FileRetry::explain)?;
        Self::refuse_binary(path, &bytes)?;
        self.document(path, file, &bytes)
    }

    // The bool tells whether the file was written.
    pub fn save(&self, request: &SaveRequest) -> Result<(SaveOutcome, bool), anyhow::Error> {
        let path = &request.path;
        let file = self.repo.guard.target(path)?;
        self.repo.writing_if(&[path], || {
            let old = match FileRetry::read(&file) {
                Ok(old) => old,
                Err(e) if e.kind() == io::ErrorKind::NotFound => {
                    return Ok((SaveOutcome::Missing, false));
                }
                Err(e) => return Err(FileRetry::explain(e)),
            };
            Self::refuse_binary(path, &old)?;
            if SourceText::version_of(&old) != request.base_version {
                return self.disk_changed(path, &file);
            }
            let Some(source) = SourceText::decode(&old) else {
                anyhow::bail!("the file is not UTF-8 text");
            };
            let new = source.apply(&request.edits)?;
            let wrote = new != old;
            if wrote && !AtomicFile::replace(&file, &new, &request.base_version)? {
                return self.disk_changed(path, &file);
            }
            let outcome = SaveOutcome::Saved {
                version: SourceText::version_of(&new),
                // The bytes are saved, so a time that cannot be read is not a failure.
                modified_ms: fs::metadata(&file).map_or(0, |metadata| Stamp::millis(&metadata)),
            };
            Ok((outcome, wrote))
        })
    }

    // The bool tells whether the note itself was written.
    pub fn merge(&self, request: &MergeRequest) -> Result<(MergeOutcome, bool), anyhow::Error> {
        let path = &request.path;
        let file = self.repo.guard.target(path)?;
        let mine = SourceText::normalize(&request.my_text);
        let base = SourceText::normalize(&request.base_text);
        let mut beside: Option<RepoPath> = None;

        for _ in 0..Self::MERGE_TRIES {
            let (written, _) = self.repo.writing_if(&[path], || {
                let old = match FileRetry::read(&file) {
                    Ok(old) => old,
                    // Deleted on disk and edited here: the edited note stays.
                    Err(e) if e.kind() == io::ErrorKind::NotFound => {
                        if let Some(folder) = file.parent() {
                            fs::create_dir_all(folder)?;
                        }
                        // With the line ends and the mark that the note had.
                        let bytes = SourceText::encode(&mine, request.line_end, request.bom);
                        let made = AtomicFile::create(&file, &bytes)?;
                        return Ok((made.then_some(true), made));
                    }
                    Err(e) => return Err(FileRetry::explain(e)),
                };
                Self::refuse_binary(path, &old)?;
                let Some(source) = SourceText::decode(&old) else {
                    anyhow::bail!("the file on disk is not UTF-8 text");
                };
                let other = source.text();
                let target = match TextMerger::merge(&base, &mine, &other) {
                    TextMerge::Clean(text) => text,
                    TextMerge::Conflict => {
                        beside = Some(self.keep_beside(path, &old)?);
                        mine.clone()
                    }
                };
                if target == other {
                    return Ok((Some(false), false));
                }
                let new = source.apply(&TextDiff::edits(&other, &target))?;
                let replaced = AtomicFile::replace(&file, &new, &SourceText::version_of(&old))?;
                Ok((replaced.then_some(true), replaced))
            })?;

            if let Some(wrote) = written {
                let outcome = MergeOutcome {
                    document: self.read(path, &file)?,
                    kept_beside: beside.map(String::from),
                };
                return Ok((outcome, wrote));
            }
        }
        anyhow::bail!("another program keeps changing the file")
    }

    // A zero byte marks a file that is not text. It is never shown as text and never written. A
    // note is not refused: it opens, and is only read.
    fn refuse_binary(path: &RepoPath, bytes: &[u8]) -> Result<(), anyhow::Error> {
        if bytes.contains(&0) && TreeBuilder::kind(path.file_name()) != EntryKind::Note {
            anyhow::bail!("the file is not text");
        }
        Ok(())
    }

    // The size is taken from the file system, so a file that is too large is never read.
    fn refuse_large(path: &RepoPath, file: &Path) -> Result<(), anyhow::Error> {
        if TreeBuilder::kind(path.file_name()) == EntryKind::Note {
            return Ok(());
        }
        let metadata = FileRetry::run(|| fs::metadata(file)).map_err(FileRetry::explain)?;
        if metadata.len() > Self::LARGEST_TEXT {
            anyhow::bail!("the file is larger than 5 MB");
        }
        Ok(())
    }

    fn disk_changed(
        &self,
        path: &RepoPath,
        file: &Path,
    ) -> Result<(SaveOutcome, bool), anyhow::Error> {
        let document = self.read(path, file)?;
        Ok((SaveOutcome::DiskChanged { document }, false))
    }

    fn document(
        &self,
        path: &RepoPath,
        file: &Path,
        bytes: &[u8],
    ) -> Result<Document, anyhow::Error> {
        let metadata = fs::metadata(file)?;
        let source = SourceText::decode(bytes);
        let read_only = if source.is_none() {
            Some("The file is not UTF-8 text".to_string())
        } else if bytes.contains(&0) {
            Some("The file is not text".to_string())
        } else {
            metadata
                .permissions()
                .readonly()
                .then(|| "The file is read-only".to_string())
        };
        Ok(Document {
            path: path.to_string(),
            text: source.as_ref().map_or_else(
                || SourceText::normalize(&String::from_utf8_lossy(bytes)),
                SourceText::text,
            ),
            version: SourceText::version_of(bytes),
            line_end: source.as_ref().map_or(LineEnd::Lf, SourceText::line_end),
            bom: source.as_ref().is_some_and(SourceText::has_bom),
            read_only,
            modified_ms: Stamp::millis(&metadata),
        })
    }

    // Writes the other text, with its exact bytes, beside the note. The caller holds the disk lock.
    fn keep_beside(&self, path: &RepoPath, bytes: &[u8]) -> Result<RepoPath, anyhow::Error> {
        let file_name = path.file_name();
        let (stem, end) = file_name
            .rfind('.')
            .filter(|dot| *dot > 0)
            .map_or((file_name, ""), |dot| file_name.split_at(dot));
        let when = Local::now().format("%Y-%m-%d %H.%M");
        // A long name is cut, so the longer one is still a name that a disk takes.
        let mut cut = stem.len().min(Self::LONGEST_STEM);
        while !stem.is_char_boundary(cut) {
            cut -= 1;
        }
        let stem = stem[..cut].trim_end();
        let names = FreeName::file(&format!("{stem} (from other device, {when}){end}"));
        for name in names.candidates() {
            let beside = match path.parent() {
                Some(folder) => folder.join(&name)?,
                None => RepoPath::new(&name)?,
            };
            let file = self.repo.guard.entry(&beside)?;
            if AtomicFile::create(&file, bytes)? || fs::read(&file).is_ok_and(|old| old == bytes) {
                return Ok(beside);
            }
        }
        anyhow::bail!("there is no free name for the other text")
    }
}
