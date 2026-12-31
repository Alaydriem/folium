use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use common::structs::RepoPath;
use parking_lot::Mutex;
use sha2::{Digest, Sha256};
use tauri_plugin_curia::curia;

use super::storage_entry::StorageEntry;
use super::storage_record::StorageRecord;
use crate::services::files::AtomicFile;
use crate::services::outside::OutsideBoard;

// The small storage that each artifact has in place of `localStorage`. It is app data, one file for
// each (repo, path). Writes are grouped: the disk sees at most one write of a file per delay.
pub struct ArtifactStorage {
    folder: PathBuf,
    delay: Duration,
    entries: Mutex<HashMap<String, StorageEntry>>,
    // One writer of the files at a time, so an older copy never lands on a newer one.
    writing: Mutex<()>,
    scheduled: AtomicBool,
    writes: AtomicU64,
}

impl ArtifactStorage {
    // The bytes of all keys and values of one artifact. The frame script and the bridge count the
    // same way.
    pub const LIMIT: usize = 1024 * 1024;

    pub const DELAY: Duration = Duration::from_millis(300);

    // A write that failed waits this many delays for the next try.
    const RETRY: u32 = 10;

    const HOUR_MS: u64 = 60 * 60 * 1000;
    const DAY_MS: u64 = 24 * Self::HOUR_MS;
    // The data of a page that is gone is kept this long, as the trash keeps the page.
    const KEEP_MS: u64 = 30 * Self::DAY_MS;

    pub fn new(folder: PathBuf, delay: Duration) -> Self {
        Self {
            folder,
            delay,
            entries: Mutex::new(HashMap::new()),
            writing: Mutex::new(()),
            scheduled: AtomicBool::new(false),
            writes: AtomicU64::new(0),
        }
    }

    pub fn new_shared(folder: PathBuf, delay: Duration) -> Arc<Self> {
        Arc::new(Self::new(folder, delay))
    }

    // Reads the disk the first time: call it on a blocking thread, as each method here.
    pub fn all(
        &self,
        repo_id: &str,
        path: &RepoPath,
    ) -> Result<BTreeMap<String, String>, anyhow::Error> {
        self.with(repo_id, path, |entry| Ok(entry.data.clone()))
    }

    pub fn get(
        &self,
        repo_id: &str,
        path: &RepoPath,
        key: &str,
    ) -> Result<Option<String>, anyhow::Error> {
        self.with(repo_id, path, |entry| Ok(entry.data.get(key).cloned()))
    }

    // A value of None removes the key.
    pub fn set(
        self: &Arc<Self>,
        repo_id: &str,
        path: &RepoPath,
        key: String,
        value: Option<String>,
    ) -> Result<(), anyhow::Error> {
        self.with(repo_id, path, |entry| {
            let before = entry.data.get(&key).map_or(0, |old| key.len() + old.len());
            match value {
                Some(value) => {
                    let size = entry.size - before + key.len() + value.len();
                    if size > Self::LIMIT {
                        anyhow::bail!("the storage of this artifact is full");
                    }
                    if entry.data.get(&key) != Some(&value) {
                        entry.data.insert(key, value);
                        entry.dirty = true;
                    }
                    entry.size = size;
                }
                None => {
                    if entry.data.remove(&key).is_some() {
                        entry.size -= before;
                        entry.dirty = true;
                    }
                }
            }
            Ok(())
        })?;
        self.schedule();
        Ok(())
    }

    pub fn clear(self: &Arc<Self>, repo_id: &str, path: &RepoPath) -> Result<(), anyhow::Error> {
        self.with(repo_id, path, |entry| {
            entry.dirty |= !entry.data.is_empty();
            entry.data.clear();
            entry.size = 0;
            Ok(())
        })?;
        self.schedule();
        Ok(())
    }

    // Takes the data of a moved file, or of all files below a moved folder, along.
    pub fn moved(
        self: &Arc<Self>,
        repo_id: &str,
        from: &RepoPath,
        to: &RepoPath,
    ) -> Result<(), anyhow::Error> {
        if from == to {
            return Ok(());
        }
        let below = |path: &str, folder: &RepoPath| {
            path.strip_prefix(folder.as_str())
                .filter(|rest| rest.is_empty() || rest.starts_with('/'))
                .map(str::to_string)
        };
        let _writing = self.writing.lock();
        let mut failed = !self.write_dirty();
        let records = self.records(repo_id)?;
        let mut entries = self.entries.lock();
        // A write that failed can leave data that is in memory only.
        let paths: BTreeSet<String> = records
            .iter()
            .map(|(_, record)| record.path.clone())
            .chain(
                entries
                    .values()
                    .filter(|entry| entry.repo == repo_id)
                    .map(|entry| entry.path.clone()),
            )
            .collect();
        // Data that waits at the new place is of a page that is gone. The page that arrives must
        // not read it.
        for path in &paths {
            if below(path, to).is_some() && below(path, from).is_none() {
                let name = Self::name(repo_id, path);
                entries.remove(&name);
                self.remove(&name)?;
            }
        }
        for path in &paths {
            let Some(rest) = below(path, from) else {
                continue;
            };
            let old = Self::name(repo_id, path);
            let mut entry = match entries.remove(&old) {
                Some(entry) => entry,
                None => self.read(&old, repo_id, path)?,
            };
            entry.path = format!("{to}{rest}");
            let new = Self::name(repo_id, &entry.path);
            match self.write(&new, &Self::record(&entry)) {
                Ok(()) => {
                    entry.dirty = false;
                    self.remove(&old)?;
                }
                Err(e) => {
                    curia::warn!("the storage of a moved artifact was not saved", {
                        "repo_id": repo_id,
                        "error": e.to_string(),
                    });
                    entry.dirty = true;
                    failed = true;
                }
            }
            entries.insert(new, entry);
        }
        drop(entries);
        if failed {
            self.schedule();
        }
        Ok(())
    }

    // Counts the days for which the app saw a page of the repo missing, at most 1 day at once,
    // and removes its data after 30. Nothing counts while the repo folder is not there.
    pub fn sweep(&self, repo_id: &str, root: &Path, now_ms: u64) -> Result<(), anyhow::Error> {
        if !root.is_dir() {
            return Ok(());
        }
        let _writing = self.writing.lock();
        for (name, mut record) in self.records(repo_id)? {
            let there = RepoPath::new(&record.path).is_ok_and(|path| path.to_path(root).is_file());
            let Some(seen) = record.missing_seen_ms else {
                if !there {
                    record.missing_seen_ms = Some(now_ms);
                    self.write(&name, &record)?;
                }
                continue;
            };
            if there {
                record.missing_age_ms = 0;
                record.missing_seen_ms = None;
                self.write(&name, &record)?;
                continue;
            }
            let passed = now_ms.saturating_sub(seen);
            // A time from a clock that was far ahead is given up, or the data would never age.
            let ahead = seen.saturating_sub(now_ms) > Self::DAY_MS;
            if passed >= Self::HOUR_MS || ahead {
                record.missing_age_ms += passed.min(Self::DAY_MS);
                record.missing_seen_ms = Some(now_ms);
                self.write(&name, &record)?;
            }
            if record.missing_age_ms > Self::KEEP_MS {
                let mut entries = self.entries.lock();
                if entries.get(&name).is_none_or(|entry| !entry.dirty) {
                    entries.remove(&name);
                    self.remove(&name)?;
                }
            }
        }
        Ok(())
    }

    // Writes what is not on disk yet. The app calls it before it exits.
    pub fn flush(&self) {
        let _writing = self.writing.lock();
        self.write_dirty();
    }

    // False when a file was not written. The caller holds `writing`.
    fn write_dirty(&self) -> bool {
        let waiting: Vec<(String, StorageRecord)> = self
            .entries
            .lock()
            .iter_mut()
            .filter(|(_, entry)| entry.dirty)
            .map(|(name, entry)| {
                entry.dirty = false;
                (name.clone(), Self::record(entry))
            })
            .collect();
        let mut all = true;
        for (name, record) in waiting {
            if let Err(e) = self.write(&name, &record) {
                curia::warn!("the storage of an artifact was not saved", {
                    "repo_id": record.repo.as_str(),
                    "error": e.to_string(),
                });
                if let Some(entry) = self.entries.lock().get_mut(&name) {
                    entry.dirty = true;
                }
                all = false;
            }
        }
        all
    }

    // How many times a file was written.
    pub fn writes(&self) -> u64 {
        self.writes.load(Ordering::Relaxed)
    }

    fn record(entry: &StorageEntry) -> StorageRecord {
        StorageRecord {
            repo: entry.repo.clone(),
            path: entry.path.clone(),
            data: entry.data.clone(),
            missing_age_ms: 0,
            missing_seen_ms: None,
        }
    }

    fn write(&self, name: &str, record: &StorageRecord) -> Result<(), anyhow::Error> {
        fs::create_dir_all(&self.folder)?;
        AtomicFile::write(&self.folder.join(name), &serde_json::to_vec(record)?)?;
        self.writes.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }

    fn remove(&self, name: &str) -> Result<(), anyhow::Error> {
        match fs::remove_file(self.folder.join(name)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }

    // The files of one repo. A damaged one is left for the read of its artifact.
    fn records(&self, repo_id: &str) -> Result<Vec<(String, StorageRecord)>, anyhow::Error> {
        let folder = match fs::read_dir(&self.folder) {
            Ok(folder) => folder,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(e.into()),
        };
        let mut records = Vec::new();
        for file in folder {
            let file = file?;
            let Ok(name) = file.file_name().into_string() else {
                continue;
            };
            if !name.ends_with(".json") {
                continue;
            }
            let Ok(bytes) = fs::read(file.path()) else {
                continue;
            };
            let Ok(record) = serde_json::from_slice::<StorageRecord>(&bytes) else {
                continue;
            };
            if record.repo == repo_id && name == Self::name(repo_id, &record.path) {
                records.push((name, record));
            }
        }
        Ok(records)
    }

    // Starts the writer when none waits already.
    fn schedule(self: &Arc<Self>) {
        self.schedule_in(self.delay);
    }

    fn schedule_in(self: &Arc<Self>, wait: Duration) {
        if self.scheduled.swap(true, Ordering::SeqCst) {
            return;
        }
        let storage = self.clone();
        std::thread::spawn(move || {
            std::thread::sleep(wait);
            // Cleared before the write, so a change during the write starts the next writer.
            storage.scheduled.store(false, Ordering::SeqCst);
            let all = {
                let _writing = storage.writing.lock();
                storage.write_dirty()
            };
            if !all {
                storage.schedule_in(storage.delay * Self::RETRY);
            }
        });
    }

    fn with<T>(
        &self,
        repo_id: &str,
        path: &RepoPath,
        action: impl FnOnce(&mut StorageEntry) -> Result<T, anyhow::Error>,
    ) -> Result<T, anyhow::Error> {
        // The storage of an outside page is not kept: it starts empty each time.
        if OutsideBoard::is_outside(repo_id) {
            return action(&mut StorageEntry {
                repo: repo_id.to_string(),
                path: path.to_string(),
                data: BTreeMap::new(),
                size: 0,
                dirty: false,
            });
        }
        let name = Self::name(repo_id, path.as_str());
        let mut entries = self.entries.lock();
        if !entries.contains_key(&name) {
            let entry = self.read(&name, repo_id, path.as_str())?;
            entries.insert(name.clone(), entry);
        }
        let entry = entries
            .get_mut(&name)
            .ok_or_else(|| anyhow::anyhow!("the storage is not loaded"))?;
        action(entry)
    }

    // A damaged file is kept under another name, and the artifact starts empty.
    fn read(&self, name: &str, repo_id: &str, path: &str) -> Result<StorageEntry, anyhow::Error> {
        let file = self.folder.join(name);
        let data = match fs::read(&file) {
            Ok(bytes) => match serde_json::from_slice::<StorageRecord>(&bytes) {
                Ok(record) => record.data,
                Err(e) => {
                    self.set_aside(&file)?;
                    curia::warn!("a damaged storage file was set aside", {
                        "repo_id": repo_id,
                        "error": e.to_string(),
                    });
                    BTreeMap::new()
                }
            },
            Err(e) if e.kind() == io::ErrorKind::NotFound => BTreeMap::new(),
            Err(e) => return Err(e.into()),
        };
        let size = data
            .iter()
            .map(|(key, value)| key.len() + value.len())
            .sum();
        Ok(StorageEntry {
            repo: repo_id.to_string(),
            path: path.to_string(),
            data,
            size,
            dirty: false,
        })
    }

    // No older copy is written over. When this fails, the damaged file is not written over.
    fn set_aside(&self, file: &Path) -> Result<(), anyhow::Error> {
        let mut number = 1;
        let mut copy = file.with_extension("json.damaged");
        while copy.exists() {
            number += 1;
            copy = file.with_extension(format!("json.damaged-{number}"));
        }
        fs::rename(file, copy)?;
        Ok(())
    }

    // A hash, so no repo id or path can make a file name of its own.
    fn name(repo_id: &str, path: &str) -> String {
        let mut hash = Sha256::new();
        hash.update(repo_id.as_bytes());
        hash.update([0]);
        hash.update(path.as_bytes());
        let hex: String = hash
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        format!("{hex}.json")
    }
}
