use std::fs;
use std::io;
use std::path::PathBuf;

use tauri_plugin_curia::curia;

use super::sync_record::SyncRecord;
use crate::services::files::AtomicFile;

// One record file for each repo, in the app data.
pub(crate) struct SyncStore {
    folder: PathBuf,
}

impl SyncStore {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            folder: data_dir.join("sync"),
        }
    }

    // A record that cannot be read counts as empty: every question is then asked again.
    pub fn load(&self, repo_id: &str) -> SyncRecord {
        let read = match fs::read(self.file(repo_id)) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return SyncRecord::default(),
            Err(e) => Err(e.to_string()),
        };
        read.unwrap_or_else(|error| {
            curia::warn!("could not read a sync record", { "repo_id": repo_id, "error": error });
            SyncRecord::default()
        })
    }

    pub fn save(&self, repo_id: &str, record: &SyncRecord) {
        let saved = fs::create_dir_all(&self.folder)
            .map_err(anyhow::Error::from)
            .and_then(|()| Ok(serde_json::to_vec(record)?))
            .and_then(|bytes| AtomicFile::write(&self.file(repo_id), &bytes));
        if let Err(e) = saved {
            curia::warn!("could not save a sync record", {
                "repo_id": repo_id,
                "error": e.to_string(),
            });
        }
    }

    pub fn remove(&self, repo_id: &str) {
        let _ = fs::remove_file(self.file(repo_id));
    }

    fn file(&self, repo_id: &str) -> PathBuf {
        self.folder.join(format!("{repo_id}.json"))
    }
}
