use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use common::structs::{GraphData, Link, LinkChoice, NoteLinks, RepoPath, ResolvedLink};
use rayon::prelude::*;
use walkdir::{DirEntry, WalkDir};

use super::{ChoiceFinder, FileSet, IndexedNote, LinkResolver, NoteParser, StoredLink, Unread};
use crate::services::files::{FileRetry, PathGuard, SourceText};
use crate::services::graph::GraphBuilder;
use crate::services::index_store::{IndexStore, NoteStamp};
use crate::services::search::TextFold;

// The links and the search text of one repo. The names of the files are in memory, the rest is in
// a database, and no text of a note stays in memory. It can always be built again from the disk.
pub struct RepoIndex {
    root: PathBuf,
    files: FileSet,
    store: IndexStore,
    // The notes that are left out, with the reason.
    skipped: BTreeMap<String, Unread>,
    reads: Arc<AtomicU64>,
}

impl RepoIndex {
    // A note above this size takes long enough to read that a question should not wait for it.
    const LARGE: u64 = 1024 * 1024;
    // How many notes go into the database at one time.
    const STEP: usize = 256;
    // How much text goes into the search index at one time, because a question waits for it.
    const TEXT_STEP: u64 = 256 * 1024;
    // The one dot folder whose files a link can go to.
    const ATTACHMENTS: &'static str = ".attachments";

    // An index that is gone when it is dropped.
    pub fn build(root: &Path) -> Result<Self, anyhow::Error> {
        Self::load(root, IndexStore::temporary(root)?)
    }

    // Takes over what the database `file` knows, and reads only the notes that changed since then.
    pub fn open(root: &Path, file: &Path) -> Result<Self, anyhow::Error> {
        if !root.is_dir() {
            anyhow::bail!("the repo folder is not there");
        }
        Self::load(root, IndexStore::open(file, root)?).or_else(|e| {
            if !root.is_dir() {
                return Err(e);
            }
            // The damage showed only when it was read.
            IndexStore::delete(file)?;
            Self::load(root, IndexStore::open(file, root)?)
        })
    }

    fn load(root: &Path, store: IndexStore) -> Result<Self, anyhow::Error> {
        let mut index = Self {
            root: root.to_path_buf(),
            files: FileSet::new(),
            skipped: store.unread(),
            store,
            reads: Arc::new(AtomicU64::new(0)),
        };
        let changed = index.compare()?;
        index.add(changed)?;
        Ok(index)
    }

    // Looks at every file and takes in what changed without a word. It gives back the large notes
    // among them, as `apply_small` does.
    pub fn refresh(&mut self) -> Result<Vec<String>, anyhow::Error> {
        let changed = self.compare()?;
        self.add_small(changed)
    }

    // Takes in the present state of each path, which may be a file, a folder or gone.
    pub fn apply(&mut self, paths: &[String]) -> Result<(), anyhow::Error> {
        for path in self.apply_small(paths)? {
            let note = Self::read_note(&self.root, &path);
            self.put(path, note);
        }
        self.check()
    }

    // The files of the repo that a link can go to, as they are on disk now.
    pub fn linkable(root: &Path) -> Result<FileSet, anyhow::Error> {
        let guard = PathGuard::new(root.to_path_buf())?;
        let mut files = FileSet::new();
        for path in Self::walk(root, &guard, root) {
            files.insert(path);
        }
        Ok(files)
    }

    // As `apply`, but a large note keeps what the index has of it and is given back, to be read
    // where no question waits for it and then handed to `put`.
    pub fn apply_small(&mut self, paths: &[String]) -> Result<Vec<String>, anyhow::Error> {
        let guard = PathGuard::new(self.root.clone())?;
        let real_root = fs::canonicalize(&self.root)?;
        let mut paths: Vec<&String> = paths.iter().collect();
        paths.sort();
        paths.dedup();
        let mut done: Option<&str> = None;
        let mut found = Vec::new();
        let mut gone = Vec::new();

        for path in paths {
            // A folder that was just read holds this path too.
            let covered = done.is_some_and(|folder| {
                path.strip_prefix(folder)
                    .is_some_and(|rest| rest.starts_with('/'))
            });
            if covered || RepoPath::new(path).is_err() || Self::is_hidden(path) {
                continue;
            }
            gone.extend(self.files.remove(path));
            let full = self.root.join(path);
            let Ok(metadata) = full.symlink_metadata() else {
                continue;
            };
            if metadata.is_symlink() {
                if guard.inside(&full).is_ok_and(|real| real.is_file()) {
                    found.push(path.clone());
                }
                continue;
            }
            if !Self::is_stored(&real_root, &self.root, path) {
                continue;
            }
            if metadata.is_dir() {
                found.extend(Self::walk(&self.root, &guard, &full));
                done = Some(path);
            } else {
                found.push(path.clone());
            }
        }
        for path in &found {
            self.files.insert(path.clone());
        }
        gone.retain(|path| !self.files.contains(path));
        self.forget(&gone);
        found.retain(|path| FileSet::is_note(path));
        self.add_small(found)
    }

    pub fn read_note(root: &Path, path: &str) -> Result<IndexedNote, Unread> {
        let file = root.join(path);
        // Before the text, so that a change during the read gives the file another stamp.
        let stamp = NoteStamp::of(&file).map_err(|e| Unread::held(e.to_string()))?;
        let bytes = FileRetry::read(&file).map_err(|e| Unread::held(e.to_string()))?;
        let source = SourceText::decode(&bytes).ok_or_else(|| Unread::not_text(stamp))?;
        Ok(IndexedNote::new(stamp, &source.text()))
    }

    // The notes that another program held, or that could not be read for a reason that can pass.
    pub fn held(&self) -> Vec<String> {
        self.skipped
            .iter()
            .filter(|(_, unread)| unread.may_pass)
            .map(|(path, _)| path.clone())
            .collect()
    }

    // Whether the entry is there under exactly this name. Where case does not count, the old name
    // of a rename still opens the file.
    pub fn is_stored(real_root: &Path, root: &Path, path: &str) -> bool {
        fs::canonicalize(root.join(path)).is_ok_and(|real| {
            real.strip_prefix(real_root)
                .is_ok_and(|real| real.to_string_lossy().replace('\\', "/") == path)
        })
    }

    // Takes in a note that `apply_small` left, unless it is gone by now.
    pub fn put(&mut self, path: String, note: Result<IndexedNote, Unread>) {
        if self.files.contains(&path) {
            self.reads.fetch_add(1, Ordering::Relaxed);
            self.keep(vec![(path, note)]);
        }
    }

    // Puts a part of the text that waits into the search index. False when nothing waits. It
    // changes no answer: a search reads a note that the search index does not have.
    pub fn index_text(&self) -> bool {
        let waiting = self.store.waiting(Self::TEXT_STEP);
        let texts: Vec<(i64, Option<String>)> = waiting
            .par_iter()
            .map(|(id, path)| {
                let bytes = fs::read(self.root.join(path)).ok();
                let source = bytes.and_then(|bytes| SourceText::decode(&bytes));
                (*id, source.map(|source| TextFold::fold(&source.text())))
            })
            .collect();
        self.reads.fetch_add(texts.len() as u64, Ordering::Relaxed);
        if !texts.is_empty() {
            self.store.put_texts(&texts);
        }
        !texts.is_empty() && !self.failed()
    }

    // How many notes the search index does not have yet.
    pub fn text_waiting(&self) -> u64 {
        self.store.count_waiting()
    }

    // How often a note was read since this index is in memory.
    pub fn notes_read(&self) -> u64 {
        self.reads.load(Ordering::Relaxed)
    }

    // The count behind `notes_read`, for who reads notes without holding the index.
    pub fn read_counter(&self) -> Arc<AtomicU64> {
        self.reads.clone()
    }

    // True when the database cannot be used any more. Answers since then can lack something.
    pub fn failed(&self) -> bool {
        self.store.failed()
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn files(&self) -> &FileSet {
        &self.files
    }

    // The notes that could be read, by path.
    pub fn notes(&self) -> Vec<String> {
        self.store.notes()
    }

    // Every link with the path of its note, by path and place, for some notes at a time.
    pub fn all_links(&self) -> impl Iterator<Item = Vec<(String, StoredLink)>> {
        let ends: Vec<(String, String)> = self
            .notes()
            .chunks(Self::STEP)
            .filter_map(|some| Some((some.first()?.clone(), some.last()?.clone())))
            .collect();
        ends.into_iter()
            .map(|(first, last)| self.store.links_between(&first, &last))
    }

    // The notes that can hold a folded text.
    pub fn candidates(&self, query: &str) -> Vec<String> {
        self.store.candidates(query)
    }

    pub fn skipped(&self) -> &BTreeMap<String, Unread> {
        &self.skipped
    }

    pub fn links(&self, path: &str) -> NoteLinks {
        let resolver = LinkResolver::new(&self.files);
        let outgoing = self.store.links(path);
        let outgoing = outgoing.iter().map(|link| self.link(path, link)).collect();

        // Only a link that names this file can go to it, which spares the search for the rest.
        let named = self.links_naming(FileSet::name_of(path));
        let incoming = named
            .iter()
            .filter(|(from, link)| {
                from != path && resolver.resolve(from, &link.link).path.as_deref() == Some(path)
            })
            .map(|(from, link)| self.link(from, link))
            .collect();
        NoteLinks { outgoing, incoming }
    }

    // Every link whose target ends in this file name, with the path of its note.
    pub fn links_naming(&self, name: &str) -> Vec<(String, StoredLink)> {
        let name = FileSet::loose(name);
        self.store.links_named(&name, FileSet::without_md(&name))
    }

    // One link as the page sees it.
    pub fn link(&self, from: &str, stored: &StoredLink) -> Link {
        let link = &stored.link;
        let found = LinkResolver::new(&self.files).resolve(from, link);
        Link {
            from_path: from.to_string(),
            to_path: found.path,
            raw: stored.raw.clone(),
            start: link.start,
            end: link.end,
            sentence: link.sentence.clone(),
            choices: found.choices,
        }
    }

    pub fn choices(&self, query: &str, from: &str) -> Vec<LinkChoice> {
        ChoiceFinder::new(&self.files).find(query, from)
    }

    // `raw` is a whole link, or the bare text of a target.
    pub fn resolve(&self, raw: &str, from: &str) -> ResolvedLink {
        let resolver = LinkResolver::new(&self.files);
        let (found, heading) = match NoteParser::parse(raw).into_iter().next() {
            Some(link) => (resolver.resolve(from, &link), link.heading),
            None => (resolver.wiki(from, raw.trim()), None),
        };
        ResolvedLink {
            path: found.path,
            heading,
            choices: found.choices,
        }
    }

    pub fn graph(&self) -> GraphData {
        GraphBuilder::new(self).build()
    }

    fn is_hidden(path: &str) -> bool {
        path.split('/')
            .any(|part| part.starts_with('.') && part != Self::ATTACHMENTS)
    }

    fn is_listed(entry: &DirEntry) -> bool {
        let name = entry.file_name().to_string_lossy();
        entry.depth() == 0 || !name.starts_with('.') || name == Self::ATTACHMENTS
    }

    // Takes the names of the files as they are now, forgets the notes that are gone and gives the
    // ones whose file is not surely the one that was read.
    fn compare(&mut self) -> Result<Vec<String>, anyhow::Error> {
        let guard = PathGuard::new(self.root.clone())?;
        let found = Self::walk(&self.root, &guard, &self.root);
        let known: HashMap<String, NoteStamp> = self.store.stamps();
        self.check()?;
        let changed = found
            .par_iter()
            .filter(|path| FileSet::is_note(path))
            .filter(|path| {
                !known.get(*path).is_some_and(|before| {
                    NoteStamp::of(&self.root.join(path)).is_ok_and(|now| before.holds(&now))
                })
            })
            .cloned()
            .collect();
        self.files = FileSet::new();
        for path in found {
            self.files.insert(path);
        }
        let gone: Vec<String> = known
            .into_keys()
            .filter(|path| !self.files.contains(path))
            .collect();
        self.forget(&gone);
        Ok(changed)
    }

    // The files at and below `start`. A link to a folder is not followed.
    fn walk(root: &Path, guard: &PathGuard, start: &Path) -> Vec<String> {
        WalkDir::new(start)
            .into_iter()
            .filter_entry(Self::is_listed)
            .filter_map(Result::ok)
            .filter(|entry| {
                let linked_file = entry.path_is_symlink()
                    && guard.inside(entry.path()).is_ok_and(|real| real.is_file());
                entry.file_type().is_file() || linked_file
            })
            .filter_map(|entry| {
                let relative = entry.path().strip_prefix(root).ok()?;
                let path = relative.to_str()?.replace('\\', "/");
                RepoPath::new(&path).ok()?;
                Some(path)
            })
            .collect()
    }

    fn forget(&mut self, gone: &[String]) {
        if gone.is_empty() {
            return;
        }
        self.store.remove(gone);
        for path in gone {
            self.skipped.remove(path);
        }
    }

    // Takes in the small ones of the notes `found` and gives back the large ones.
    fn add_small(&mut self, found: Vec<String>) -> Result<Vec<String>, anyhow::Error> {
        let (later, small): (Vec<String>, Vec<String>) =
            found.into_iter().partition(|path| self.is_large(path));
        self.add(small)?;
        if !later.is_empty() {
            self.store.outdate(&later);
        }
        self.check()?;
        Ok(later)
    }

    // Reads notes, several at a time. Only their links stay.
    fn add(&mut self, notes: Vec<String>) -> Result<(), anyhow::Error> {
        for some in notes.chunks(Self::STEP) {
            let read = some
                .par_iter()
                .map(|path| (path.clone(), Self::read_note(&self.root, path)))
                .collect();
            self.reads.fetch_add(some.len() as u64, Ordering::Relaxed);
            self.keep(read);
        }
        self.check()
    }

    fn keep(&mut self, notes: Vec<(String, Result<IndexedNote, Unread>)>) {
        self.store.put(&notes);
        for (path, note) in notes {
            match note {
                Ok(_) => self.skipped.remove(&path),
                Err(unread) => self.skipped.insert(path, unread),
            };
        }
    }

    fn check(&self) -> Result<(), anyhow::Error> {
        if self.failed() {
            anyhow::bail!("the index of the repo cannot be used any more");
        }
        Ok(())
    }

    fn is_large(&self, path: &str) -> bool {
        fs::metadata(self.root.join(path)).is_ok_and(|file| file.len() > Self::LARGE)
    }
}
