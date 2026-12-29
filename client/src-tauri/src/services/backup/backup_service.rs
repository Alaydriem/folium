use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use common::errors::SyncError;
use common::structs::{AppSettings, BackupFile, BackupRepo, BackupSettings, Repo};
use parking_lot::Mutex;
use tauri_plugin_curia::curia;

use super::{BackupAddress, BackupState};
use crate::services::files::AtomicFile;
use crate::services::sync::RepoProvisioner;

// The one file that the backup of a phone takes, and the repos of it that wait for a download.
pub(crate) struct BackupService {
    data_dir: PathBuf,
    provisioner: Arc<RepoProvisioner>,
    // Only a phone with a backup of its own has a file.
    on: AtomicBool,
    // Set when the file could not be read into this phone, so that nothing replaces it.
    held: AtomicBool,
    // The repos that the log named as left out for their address, so that each is named once.
    left_out: Mutex<HashSet<String>>,
    // Held from the read of the lists to the end of the write, so that the last write has the
    // last word.
    writing: tokio::sync::Mutex<()>,
}

impl BackupService {
    const FOLDER: &'static str = "backup";
    const FILE: &'static str = "folium.json";
    const WAITING: &'static str = "waiting.json";

    pub fn new(data_dir: PathBuf, provisioner: Arc<RepoProvisioner>) -> Self {
        Self {
            data_dir,
            provisioner,
            on: AtomicBool::new(cfg!(target_os = "android")),
            held: AtomicBool::new(false),
            left_out: Mutex::new(HashSet::new()),
            writing: tokio::sync::Mutex::new(()),
        }
    }

    pub fn turn(&self, on: bool) {
        self.on.store(on, Ordering::Relaxed);
    }

    pub fn is_on(&self) -> bool {
        self.on.load(Ordering::Relaxed)
    }

    // Keeps the file as it is for the rest of this run.
    pub fn hold(&self) {
        self.held.store(true, Ordering::SeqCst);
    }

    pub fn may_write(&self) -> bool {
        self.is_on() && !self.held.load(Ordering::SeqCst)
    }

    // What the log says of an error. The words of one can hold a folder or an address.
    pub fn kind(error: &anyhow::Error) -> &'static str {
        if error.is::<io::Error>() {
            "io"
        } else if error.is::<serde_json::Error>() {
            "format"
        } else if error.is::<SyncError>() {
            "git"
        } else {
            "other"
        }
    }

    pub async fn writing(&self) -> tokio::sync::MutexGuard<'_, ()> {
        self.writing.lock().await
    }

    pub fn waiting_path(&self) -> PathBuf {
        self.data_dir.join(Self::WAITING)
    }

    // A damaged list is an error, so nothing writes over it.
    pub fn waiting(&self) -> Result<Vec<BackupRepo>, anyhow::Error> {
        match fs::read(self.waiting_path()) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|e| anyhow::anyhow!("{} is damaged: {e}", Self::WAITING)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(e.into()),
        }
    }

    pub fn store_waiting(&self, waiting: &[BackupRepo]) -> Result<(), anyhow::Error> {
        fs::create_dir_all(&self.data_dir)?;
        AtomicFile::write(&self.waiting_path(), &serde_json::to_vec_pretty(waiting)?)
    }

    pub fn state(&self) -> Result<BackupState, anyhow::Error> {
        let bytes = match fs::read(self.path()) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(BackupState::None),
            Err(e) => return Err(e.into()),
        };
        let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
            return Ok(BackupState::Damaged);
        };
        if value["version"]
            .as_u64()
            .is_some_and(|version| version > u64::from(BackupFile::VERSION))
        {
            return Ok(BackupState::Later);
        }
        Ok(serde_json::from_value(value).map_or(BackupState::Damaged, BackupState::Read))
    }

    // The caller holds `writing`. The file of a later version stays as it is.
    pub async fn write(
        &self,
        repos: &[Repo],
        waiting: Vec<BackupRepo>,
        settings: AppSettings,
    ) -> Result<(), anyhow::Error> {
        let former = match self.state()? {
            BackupState::Later => {
                curia::warn!("the backup of a later version was not replaced");
                return Ok(());
            }
            BackupState::Read(file) => file.repos,
            BackupState::None | BackupState::Damaged => Vec::new(),
        };
        let mut kept = Vec::new();
        for repo in repos {
            if let Some(entry) = self.entry(repo, &former).await {
                kept.push(entry);
            }
        }
        for entry in waiting {
            if repos.iter().all(|repo| repo.id != entry.id) {
                kept.push(entry);
            }
        }
        let file = BackupFile {
            version: BackupFile::VERSION,
            repos: kept,
            settings: BackupSettings {
                author_name: settings.author_name,
                author_email: settings.author_email,
                show_marks: settings.show_marks,
                external_content: settings.external_content,
                relay_address: settings.relay_address,
            },
        };
        let bytes = serde_json::to_vec_pretty(&file)?;
        let path = self.path();
        if fs::read(&path).is_ok_and(|now| now == bytes) {
            return Ok(());
        }
        fs::create_dir_all(self.data_dir.join(Self::FOLDER))?;
        AtomicFile::write(&path, &bytes)
    }

    // None for a repo that cannot be downloaded. One whose git config cannot be read now keeps
    // what the file had of it.
    async fn entry(&self, repo: &Repo, former: &[BackupRepo]) -> Option<BackupRepo> {
        let root = Path::new(&repo.root);
        let synced = repo.settings.sync_branch.clone();
        let address = match self.provisioner.address(root, synced.clone()).await {
            Ok(address) => address?,
            Err(e) => {
                curia::warn!("the address of a repo could not be read", {
                    "repo_id": repo.id.clone(),
                    "kind": Self::kind(&e),
                });
                return former.iter().find(|entry| entry.id == repo.id).cloned();
            }
        };
        let Some(address) = BackupAddress::of(&address) else {
            if self.left_out.lock().insert(repo.id.clone()) {
                curia::warn!("a repo is not in the backup, for its address", {
                    "repo_id": repo.id.clone(),
                });
            }
            return None;
        };
        let branch = match synced {
            Some(branch) => Some(branch),
            None => self.provisioner.current_branch(root).await.ok().flatten(),
        };
        let settings = &repo.settings;
        Some(BackupRepo {
            id: repo.id.clone(),
            name: repo.name.clone(),
            address,
            branch,
            color: settings.color,
            dye: settings.dye.clone(),
            icon: settings.icon.clone(),
            sync_on: settings.sync_on,
            sync_idle_secs: settings.sync_idle_secs,
            commit_message: settings.commit_message.clone(),
            deletion_limit: settings.deletion_limit,
            inbox_folder: settings.inbox_folder.clone(),
            pause_moved: settings.pause_moved,
        })
    }

    fn path(&self) -> PathBuf {
        self.data_dir.join(Self::FOLDER).join(Self::FILE)
    }
}
