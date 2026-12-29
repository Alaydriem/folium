use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};

use parking_lot::{Mutex, RwLock};
use tauri_plugin_curia::curia;

use super::{FileSet, TextStep};
use crate::services::index_store::NoteStamp;
use crate::services::search::backend::{PlainBackend, SearchBackend, SearchBackendType};

// Keeps the search backend of one repo up to date with its notes and HTML artifacts. Where a
// method takes `all`, these are all readable notes with the stamps of their links, and all pages:
// a backend that failed is filled with them again. The stamp of a page is kept by the backend
// alone.
pub struct TextFeed {
    root: PathBuf,
    search: RwLock<SearchBackendType>,
    // None when the search is kept only as long as this index.
    search_file: Option<PathBuf>,
    // How often the search backend failed and was replaced.
    failures: AtomicU32,
    // How often text was taken out: a step that was read before that is not taken in.
    revision: AtomicU64,
    // The files whose text the backend does not have yet.
    unsent: Mutex<BTreeMap<String, NoteStamp>>,
    // The files that never go to the backend: too much text, or they could not be read.
    unsendable: Mutex<BTreeSet<String>>,
}

impl TextFeed {
    // How many files are read for the backend at one time.
    const STEP: usize = 256;
    // How large the files of one step are, because a question waits while their text goes in. A
    // larger file is a step of its own.
    const TEXT_STEP: u64 = 256 * 1024;
    // A larger text stays out of the backend: putting it in would hold up the questions for too
    // long. For a note this is the size of its file.
    const LARGEST_TEXT: u64 = 1024 * 1024;

    pub fn new(root: PathBuf, search: SearchBackendType, search_file: Option<PathBuf>) -> Self {
        Self {
            root,
            search: RwLock::new(search),
            search_file,
            failures: AtomicU32::new(0),
            revision: AtomicU64::new(0),
            unsent: Mutex::new(BTreeMap::new()),
            unsendable: Mutex::new(BTreeSet::new()),
        }
    }

    // Matches the backend to the files as they are when the index is opened. `is_there` says
    // whether the repo still has a file.
    pub fn take_over(
        &self,
        is_there: impl Fn(&str) -> bool,
        all: impl Fn() -> Vec<(String, NoteStamp)>,
    ) {
        // Files that went while the links did not know them.
        if let Some(had) = self.searched(|search| search.paths(), &all) {
            let gone: Vec<String> = had.into_iter().filter(|path| !is_there(path)).collect();
            self.forget(&gone, &all);
        }
        let files = self.sort_out(all());
        let waiting = self.searched(|search| search.waiting(&files), &all);
        let unsent = match waiting {
            Some(waiting) => {
                let waiting: BTreeSet<String> = waiting.into_iter().collect();
                files
                    .into_iter()
                    .filter(|(path, _)| waiting.contains(path))
                    .collect()
            }
            None => files,
        };
        *self.unsent.lock() = unsent.into_iter().collect();
    }

    // The file changed and its text is to be sent.
    pub fn expect(&self, path: String, stamp: NoteStamp) {
        // A page is sorted out by its text, which is not known yet.
        if !FileSet::is_page(&path) && stamp.size > Self::LARGEST_TEXT {
            self.read_always(path);
        } else {
            self.unsendable.lock().remove(&path);
            self.unsent.lock().insert(path, stamp);
        }
    }

    // Pages can have changed with no word of it.
    pub fn look_at(
        &self,
        pages: Vec<(String, NoteStamp)>,
        all: impl Fn() -> Vec<(String, NoteStamp)>,
    ) {
        let Some(waiting) = self.searched(|search| search.waiting(&pages), &all) else {
            return;
        };
        let mut waiting: BTreeSet<String> = waiting.into_iter().collect();
        // A search reads these from their files anyway.
        for path in self.unsendable.lock().iter() {
            waiting.remove(path);
        }
        self.forget(&waiting.iter().cloned().collect::<Vec<_>>(), &all);
        for (path, stamp) in pages {
            if waiting.contains(&path) {
                self.expect(path, stamp);
            }
        }
    }

    // A search reads this file itself.
    pub fn read_always(&self, path: String) {
        self.unsent.lock().remove(&path);
        self.unsendable.lock().insert(path);
    }

    // The file is gone or cannot be read: there is nothing to send or to search.
    pub fn leave_out(&self, path: &str) {
        self.unsent.lock().remove(path);
        self.unsendable.lock().remove(path);
    }

    // Takes the text of these files out of the backend.
    pub fn forget(&self, paths: &[String], all: impl Fn() -> Vec<(String, NoteStamp)>) {
        if !paths.is_empty() {
            self.revision.fetch_add(1, Ordering::SeqCst);
            self.searched(|search| search.forget(paths), all);
        }
    }

    // The text of a page, when the backend has it as the file is now.
    pub fn page(&self, path: &str, all: impl Fn() -> Vec<(String, NoteStamp)>) -> Option<String> {
        if self.unsent.lock().contains_key(path) {
            return None;
        }
        self.searched(|search| search.page(path), all).flatten()
    }

    // The next part of the text that waits. None when nothing waits.
    pub fn next_step(&self) -> Option<TextStep> {
        let mut total = 0;
        let waiting: Vec<(String, NoteStamp)> = self
            .unsent
            .lock()
            .iter()
            .take(Self::STEP)
            .take_while(|(_, stamp)| {
                let is_first = total == 0;
                total += stamp.size.max(1);
                is_first || total <= Self::TEXT_STEP
            })
            .map(|(path, stamp)| (path.clone(), *stamp))
            .collect();
        let revision = self.revision.load(Ordering::SeqCst);
        (!waiting.is_empty()).then(|| TextStep::new(self.root.clone(), revision, waiting))
    }

    // Gives a step that was read to the backend. It changes no answer: a search reads a file that
    // the backend does not have.
    pub fn take_in(&self, step: TextStep, all: impl Fn() -> Vec<(String, NoteStamp)>) {
        // What was read before a change can be old. It still waits, and is read again.
        if step.revision() != self.revision.load(Ordering::SeqCst) {
            return;
        }
        let current: BTreeSet<String> = {
            let unsent = self.unsent.lock();
            step.files()
                .iter()
                .filter(|(path, stamp)| unsent.get(path) == Some(stamp))
                .map(|(path, _)| path.clone())
                .collect()
        };
        let mut texts = Vec::new();
        let mut kept_out = Vec::new();
        for (path, text) in step.into_read() {
            if !current.contains(&path) {
                continue;
            }
            match text {
                Some(text)
                    if text
                        .page
                        .as_ref()
                        .is_none_or(|page| page.len() as u64 <= Self::LARGEST_TEXT) =>
                {
                    texts.push(text);
                }
                _ => kept_out.push(path),
            }
        }
        // The backend is told before the files stop to wait, so no question misses one.
        self.searched(
            |search| {
                search.put(&texts)?;
                // What the backend had of a file that is kept out now is old.
                search.forget(&kept_out)?;
                let mut unsent = self.unsent.lock();
                for text in &texts {
                    unsent.remove(&text.path);
                }
                for path in &kept_out {
                    unsent.remove(path);
                    self.unsendable.lock().insert(path.clone());
                }
                Ok(())
            },
            all,
        );
    }

    // How many files the backend does not have yet.
    pub fn waiting(&self) -> u64 {
        self.unsent.lock().len() as u64
    }

    // The files that can hold a folded text: those the backend names, and those it does not have.
    // None when the backend failed.
    pub fn candidates(
        &self,
        word: &str,
        all: impl Fn() -> Vec<(String, NoteStamp)>,
    ) -> Option<BTreeSet<String>> {
        self.searched(
            |search| {
                // Before the question: a file that stops waiting after this is in the backend.
                let mut found: BTreeSet<String> = self.unsent.lock().keys().cloned().collect();
                found.extend(self.unsendable.lock().iter().cloned());
                found.extend(search.can_hold(word)?);
                Ok(found)
            },
            all,
        )
    }

    // The files that go to the backend. The others are noted as ones that a search always reads.
    fn sort_out(&self, all: Vec<(String, NoteStamp)>) -> Vec<(String, NoteStamp)> {
        let (large, small): (Vec<_>, Vec<_>) = all
            .into_iter()
            .partition(|(path, stamp)| !FileSet::is_page(path) && stamp.size > Self::LARGEST_TEXT);
        *self.unsendable.lock() = large.into_iter().map(|(path, _)| path).collect();
        small
    }

    // None when the backend failed. It is then replaced, and every file waits again.
    fn searched<T>(
        &self,
        ask: impl FnOnce(&SearchBackendType) -> Result<T, anyhow::Error>,
        all: impl Fn() -> Vec<(String, NoteStamp)>,
    ) -> Option<T> {
        let (answer, failures) = {
            let search = self.search.read();
            let failures = self.failures.load(Ordering::SeqCst);
            (ask(&search), failures)
        };
        match answer {
            Ok(answer) => Some(answer),
            Err(e) => {
                curia::warn!("the search database cannot be used and is made again", {
                    "error": e.to_string(),
                });
                self.replace(failures, all);
                None
            }
        }
    }

    // The first failure makes the database again. A second one leaves the search without it.
    fn replace(&self, failures: u32, all: impl Fn() -> Vec<(String, NoteStamp)>) {
        let mut search = self.search.write();
        // Another question saw the same failure first.
        if self.failures.load(Ordering::SeqCst) != failures {
            return;
        }
        self.failures.fetch_add(1, Ordering::SeqCst);
        self.revision.fetch_add(1, Ordering::SeqCst);
        // Closes the old database before its file is deleted.
        *search = SearchBackendType::Plain(PlainBackend::new());
        if failures == 0 {
            *search = match &self.search_file {
                Some(file) => {
                    if let Err(e) = SearchBackendType::delete(file) {
                        curia::warn!("could not delete a search database", {
                            "error": e.to_string(),
                        });
                    }
                    SearchBackendType::open(file, &self.root)
                }
                None => SearchBackendType::temporary(),
            };
        }
        let files = self.sort_out(all());
        *self.unsent.lock() = files.into_iter().collect();
    }
}
