use std::collections::BTreeMap;
use std::io;

use common::structs::RepoPath;
use serde::Serialize;
use serde_json::Value;
use tauri_plugin_curia::curia;

use super::{AtomicFile, FileRetry, OpenRepo, SourceText};

// A JSON file that Folium keeps in a repo so that it syncs. One item is on one line and the items
// are sorted, so that git can merge two copies. The caller holds the write lock of the repo.
pub struct ItemFile {
    repo: OpenRepo,
    path: &'static str,
}

impl ItemFile {
    pub fn new(repo: OpenRepo, path: &'static str) -> Self {
        Self { repo, path }
    }

    // None when the file is not there.
    pub fn read(&self) -> Result<Option<Vec<u8>>, anyhow::Error> {
        let file = self.repo.guard.target(&RepoPath::new(self.path)?)?;
        match FileRetry::read(&file) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(FileRetry::explain(e)),
        }
    }

    // False when the file holds these bytes already.
    pub fn save(&self, old: Option<&[u8]>, new: &[u8]) -> Result<bool, anyhow::Error> {
        if old == Some(new) {
            return Ok(false);
        }
        let path = RepoPath::new(self.path)?;
        let file = self.repo.guard.target(&path)?;
        self.repo.writing(&[&path], || {
            if let Some(folder) = file.parent() {
                std::fs::create_dir_all(folder)?;
            }
            AtomicFile::write(&file, new)
        })?;
        Ok(true)
    }

    // Copies a damaged file, and tells whether the copy is new. The name comes from the content,
    // so one damaged file makes one copy.
    pub fn keep(&self, bytes: &[u8]) -> Result<(RepoPath, bool), anyhow::Error> {
        let version = SourceText::version_of(bytes);
        let name = self.path.strip_suffix(".json").unwrap_or(self.path);
        let copy = RepoPath::new(&format!("{name}-damaged-{}.json", &version[..8]))?;
        let file = self.repo.guard.entry(&copy)?;
        let made = self
            .repo
            .writing(&[&copy], || AtomicFile::create(&file, bytes))?;
        Ok((copy, made))
    }

    pub fn warn_damaged(&self) {
        curia::warn!("a damaged file of Folium stays as it is", {
            "repo_id": self.repo.id.as_str(),
            "path": self.path,
        });
    }

    // The path that an item is about: the item itself, or its `path`.
    pub fn path_of(item: &Value) -> Option<&str> {
        item.as_str()
            .or_else(|| item.get("path").and_then(Value::as_str))
    }

    // What tells items apart. An item without a path is its own key, so that it is not dropped.
    pub fn key_of(item: &Value) -> String {
        Self::path_of(item).map_or_else(|| item.to_string(), str::to_string)
    }

    // The rest of a path that is `entry` or below it.
    pub fn below<'p>(path: &'p str, entry: &RepoPath) -> Option<&'p str> {
        path.strip_prefix(entry.as_str())
            .filter(|rest| rest.is_empty() || rest.starts_with('/'))
    }

    // The whole file, from the JSON text of each key.
    pub fn encode(keys: BTreeMap<String, String>) -> Vec<u8> {
        let keys: Vec<String> = keys
            .into_iter()
            .map(|(key, value)| format!("{}:{value}", Value::String(key)))
            .collect();
        format!("{{{}}}\n", keys.join(",")).into_bytes()
    }

    pub fn list<T: Serialize>(items: &[T]) -> Result<String, anyhow::Error> {
        if items.is_empty() {
            return Ok("[]".to_string());
        }
        let lines = items
            .iter()
            .map(serde_json::to_string)
            .collect::<Result<Vec<_>, _>>()?;
        Ok(format!("[\n{}\n]", lines.join(",\n")))
    }
}
