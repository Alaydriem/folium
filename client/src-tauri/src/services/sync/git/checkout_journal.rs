use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;

use common::errors::SyncError;
use common::structs::sync::backend::OutsideChange;
use git2::Repository;
use serde::{Deserialize, Serialize};
use tauri_plugin_curia::curia;

use super::checkout_entry::CheckoutEntry;
use super::failure::Failure;
use crate::services::files::AtomicFile;

// Written before the branch moves and removed after the last file. While it exists, the files
// that are still old are not edits: they are waiting to be written.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct CheckoutJournal {
    pub to: String,
    // The branch the merge moved.
    #[serde(default)]
    pub branch: String,
    // Whose changes these are, for the name of a second version.
    pub device: String,
    pub seconds: i64,
    pub entries: Vec<CheckoutEntry>,
    // What the merge says that another program changed, for who finishes it.
    #[serde(default)]
    pub outside: Vec<OutsideChange>,
}

impl CheckoutJournal {
    pub fn load(repo: &Repository) -> Result<Option<Self>, SyncError> {
        match fs::read(Self::file(repo)) {
            Ok(bytes) => match serde_json::from_slice(&bytes) {
                Ok(journal) => Ok(Some(journal)),
                Err(e) => Self::set_aside(repo, &e.to_string()).map(|()| None),
            },
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(Failure::io(e)),
        }
    }

    pub fn save(&self, repo: &Repository) -> Result<(), SyncError> {
        let bytes = serde_json::to_vec(self).map_err(Failure::io)?;
        AtomicFile::write(&Self::file(repo), &bytes).map_err(Failure::io)
    }

    pub fn remove(repo: &Repository) -> Result<(), SyncError> {
        match fs::remove_file(Self::file(repo)) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(e) => Err(Failure::io(e)),
        }
    }

    // A journal that cannot be read would stop every later sync. It is kept for a person to
    // look at, and the next scan takes the folder as it is.
    fn set_aside(repo: &Repository, error: &str) -> Result<(), SyncError> {
        let name = format!("folium-checkout.unreadable-{}.json", uuid::Uuid::new_v4());
        curia::warn!("set an unreadable merge journal aside", { error: error.to_string() });
        fs::rename(Self::file(repo), repo.path().join(name)).map_err(Failure::io)
    }

    fn file(repo: &Repository) -> PathBuf {
        repo.path().join("folium-checkout.json")
    }
}
