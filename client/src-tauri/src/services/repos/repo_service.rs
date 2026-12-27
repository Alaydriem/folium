use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use common::errors::SyncError;
use common::request::AddRepo;
use common::structs::sync::backend::{CloneStep, CloneWatch, StopFlag};
use common::structs::{
    AppEvent, AppSettings, ClonePhase, GitIdentity, Repo, RepoPath, RepoSettings,
};
use common::traits::SyncBackend;
use serde::Serialize;
use serde::de::DeserializeOwned;
use tauri_plugin_curia::curia;
use uuid::Uuid;

use super::{CloneBoard, CloneMeter, RootPlace};
use crate::app_paths::AppPaths;
use crate::credentials::TokenStore;
use crate::events::EventBus;
use crate::services::files::{AtomicFile, DiskState, OpenRepo, PathGuard, RepoLocks};
use crate::services::sync::{
    CloneLogin, RemoteAddress, RepoProvisioner, StateText, SyncBackendType,
};

pub struct RepoService {
    paths: AppPaths,
    place: RootPlace,
    tokens: Arc<TokenStore>,
    provisioner: Arc<RepoProvisioner>,
    events: EventBus,
    disk: Arc<DiskState>,
    locks: RepoLocks,
    clones: CloneBoard,
    // Held while the list or the settings change.
    changes: tokio::sync::Mutex<()>,
}

impl RepoService {
    const LIST: &'static str = "repos.json";
    const SETTINGS: &'static str = "settings.json";
    const REMOVED: &'static str = "removed.json";
    const OWN_NAME: &'static str = "Notes";
    // How the folder of a clone that is not whole yet is named.
    pub(crate) const STAGING: &'static str = ".folium-clone-";

    pub fn new(
        paths: AppPaths,
        tokens: Arc<TokenStore>,
        provisioner: Arc<RepoProvisioner>,
        events: EventBus,
    ) -> Self {
        Self {
            place: RootPlace::new(paths.data_dir.clone()),
            paths,
            tokens,
            provisioner,
            events,
            disk: Arc::new(DiskState::new()),
            locks: RepoLocks::new(),
            clones: CloneBoard::default(),
            changes: tokio::sync::Mutex::new(()),
        }
    }

    pub fn new_shared(
        paths: AppPaths,
        tokens: Arc<TokenStore>,
        provisioner: Arc<RepoProvisioner>,
        events: EventBus,
    ) -> Arc<Self> {
        Arc::new(Self::new(paths, tokens, provisioner, events))
    }

    pub async fn list(&self) -> Result<Vec<Repo>, anyhow::Error> {
        let mut repos = self.stored()?;
        for repo in &mut repos {
            repo.missing = !Path::new(&repo.root).is_dir();
        }
        Ok(repos)
    }

    pub async fn get(&self, repo_id: &str) -> Result<Repo, anyhow::Error> {
        self.list()
            .await?
            .into_iter()
            .find(|repo| repo.id == repo_id)
            .ok_or_else(|| anyhow::anyhow!("there is no repo with that id"))
    }

    // A clone runs without the lock of the list, so that the other repos can still change.
    pub async fn add(&self, request: AddRepo) -> Result<Repo, anyhow::Error> {
        // For a clone: how it signs in.
        let login = match &request {
            AddRepo::Clone { url, token, .. } => Some(CloneLogin::of(url, token.as_deref())),
            _ => None,
        };
        let added = self.add_repo(request).await;
        match login {
            Some(login) => added.map_err(|e| anyhow::anyhow!(StateText::clone_failure(&e, &login))),
            None => added,
        }
    }

    async fn add_repo(&self, request: AddRepo) -> Result<Repo, anyhow::Error> {
        let id = Uuid::new_v4().to_string();
        let ticket = match &request {
            AddRepo::Clone { clone_id, .. } => Some(self.clones.open(clone_id)),
            _ => None,
        };
        let changes = self.changes.lock().await;
        let repos = self.stored()?;
        let mut taken: Vec<PathBuf> = repos.iter().map(|repo| repo.root.clone().into()).collect();
        taken.extend(self.clones.roots());
        match request {
            AddRepo::Open { root, sync } => {
                let root = Self::free_root(&taken, &root)?;
                if !root.is_dir() {
                    anyhow::bail!("there is no folder for the repo there");
                }
                self.provisioner.open(&root).await?;
                self.list_new(id, root, None, sync, None).await
            }
            AddRepo::New { root } => {
                let root = match root {
                    Some(root) => Self::free_root(&taken, &root)?,
                    None => self.own_root(&id, Self::OWN_NAME)?,
                };
                self.provisioner.init(&root).await?;
                self.list_new(id, root, None, false, None).await
            }
            AddRepo::Clone {
                url,
                root,
                token,
                clone_id,
                sync,
            } => {
                let url = RemoteAddress::readable(&url)?;
                let own = root.is_none();
                let root = match root {
                    Some(root) => Self::free_root(&taken, &root)?,
                    None => self.own_root(&id, Self::name_in(&url))?,
                };
                let ticket = ticket.ok_or_else(|| anyhow::anyhow!("the clone has no place"))?;
                ticket.hold(&root);
                drop(changes);

                let meter = Arc::new(CloneMeter::new(
                    self.events.clone(),
                    clone_id,
                    Self::name_of(&root),
                ));
                meter.report(CloneStep {
                    phase: ClonePhase::Connecting,
                    done: 0,
                    total: 0,
                    bytes: 0,
                });
                let theirs = meter.clone();
                let existed = root.exists();
                let watch = CloneWatch::new(ticket.stop(), move |step| theirs.report(step));
                let cloned = self
                    .provisioner
                    .clone_watched(&url, &root, token.as_deref(), watch)
                    .await;
                meter.finish();
                if cloned.is_err()
                    && own
                    && let Some(folder) = root.parent()
                {
                    // Only an empty folder can go this way.
                    let _ = fs::remove_dir(folder);
                }
                let token = cloned?;
                let _changes = self.changes.lock().await;
                let stop = ticket.stop();
                let listed = self
                    .list_new(id, root.clone(), token, sync, Some(&stop))
                    .await;
                // A cancel that came while the clone waited for the list.
                if listed.is_err() && stop.is_stopped() {
                    self.provisioner.take_back_clone(&root, existed).await?;
                    if own && let Some(folder) = root.parent() {
                        let _ = fs::remove_dir(folder);
                    }
                }
                listed
            }
        }
    }

    // Whether sync could be on for this folder, so that the page asks before the add. A folder
    // that cannot be read says no, and the add then says why.
    pub async fn folder_syncs(&self, root: &str) -> bool {
        matches!(
            self.provisioner.remote_branch(Path::new(root)).await,
            Ok(Some(_))
        )
    }

    // The address that the repo syncs with, without a login. None without a remote.
    pub async fn address(&self, repo_id: &str) -> Result<Option<String>, anyhow::Error> {
        let repo = self.get(repo_id).await?;
        let address = self
            .provisioner
            .address(Path::new(&repo.root), repo.settings.sync_branch)
            .await?;
        Ok(address.as_deref().map(RemoteAddress::shown))
    }

    // Writes the address that the repo syncs with. A first address turns sync on. None when it is
    // the address that is saved already. Otherwise whether the address needs a token that is not
    // there: the saved one was for another server, or the old address held its own login. A save that fails changes nothing. `SyncEngine::set_address` calls it between two syncs.
    pub(crate) async fn set_address(
        &self,
        repo_id: &str,
        address: &str,
    ) -> Result<Option<bool>, anyhow::Error> {
        let address = RemoteAddress::check(address)?;
        let _changes = self.changes.lock().await;
        let mut repos = self.stored()?;
        let Some(repo) = repos.iter_mut().find(|repo| repo.id == repo_id) else {
            anyhow::bail!("there is no repo with that id");
        };
        let root = PathBuf::from(&repo.root);
        let synced = repo.settings.sync_branch.clone();
        let before = self.provisioner.address(&root, synced.clone()).await?;
        // The same address again, also in the form that the page shows.
        if before
            .as_deref()
            .is_some_and(|old| old == address || RemoteAddress::shown(old) == address.as_str())
        {
            return Ok(None);
        }
        let first = before.is_none() && !repo.settings.sync_on;
        let branch = match first {
            true => self.provisioner.current_branch(&root).await?,
            false => None,
        };
        if branch.is_some() {
            repo.settings.sync_on = true;
            repo.settings.sync_branch = branch;
        }
        let moved = before
            .as_deref()
            .is_some_and(|old| !RemoteAddress::same_server(old, &address));
        let token = match moved {
            true => self.tokens.get(repo_id)?,
            false => None,
        };
        let web = address.starts_with("http://") || address.starts_with("https://");
        let lost = web && before.as_deref().is_some_and(RemoteAddress::holds_login);
        let needed = token.is_some() || (lost && self.tokens.get(repo_id).ok().flatten().is_none());
        // The token goes before the address is written, so that no stop in between can leave it
        // beside the address of another server.
        if token.is_some() {
            self.tokens.delete(repo_id)?;
        }
        let written = self
            .write_address(repo_id, &root, &address, synced, first.then_some(&repos))
            .await;
        if let Err(e) = written {
            // Only beside the address that it was saved for.
            if let Some(token) = &token {
                let synced = repos
                    .iter()
                    .find(|repo| repo.id == repo_id)
                    .and_then(|repo| repo.settings.sync_branch.clone());
                if self.provisioner.address(&root, synced).await.ok() == Some(before) {
                    self.tokens.set(repo_id, token)?;
                }
            }
            return Err(e);
        }
        curia::info!("a remote address was saved", {
            "repo_id": repo_id,
            "token_removed": token.is_some(),
        });
        self.events.publish(AppEvent::RepoUpdated {
            repo_id: repo_id.to_string(),
        });
        Ok(Some(needed))
    }

    // The config of the repo, and the list when the first address turns sync on: both or neither.
    async fn write_address(
        &self,
        repo_id: &str,
        root: &Path,
        address: &str,
        synced: Option<String>,
        list: Option<&Vec<Repo>>,
    ) -> Result<(), anyhow::Error> {
        let _held = self.write_lock(repo_id).lock_owned().await;
        // The words of git can hold the address.
        let config = self
            .provisioner
            .set_address(root, address, synced)
            .await
            .map_err(|_| anyhow::anyhow!("Folium could not write the address into this repo."))?;
        if let Some(repos) = list
            && let Err(e) = self.store_list(repos)
        {
            self.provisioner.restore_config(root, config).await?;
            return Err(e);
        }
        Ok(())
    }

    // Keeps the list from changing while the guard lives.
    pub async fn pause_list(&self) -> tokio::sync::MutexGuard<'_, ()> {
        self.changes.lock().await
    }

    pub fn cancel_clone(&self, clone_id: &str) {
        self.clones.cancel(clone_id);
    }

    // A clone that the end of the app cut off, or a server that never answered, leaves its folder.
    // Only the folders in Folium's own place go: beside a folder that the person chose, nothing
    // says who made it. Desktop runs one instance, so only the clones of this process can be live.
    pub async fn sweep_clones(&self) {
        let _changes = self.changes.lock().await;
        let live: Vec<PathBuf> = self
            .clones
            .roots()
            .iter()
            .filter_map(|root| root.parent().map(Path::to_path_buf))
            .collect();
        let own = self.paths.data_dir.join(RootPlace::OWN);
        let swept = tokio::task::spawn_blocking(move || Self::sweep(&own, &live)).await;
        if let Err(e) = swept {
            curia::warn!("left clone folders were not removed", { error: e.to_string() });
        }
    }

    fn sweep(own: &Path, live: &[PathBuf]) {
        let inside = |folder: &Path| {
            fs::read_dir(folder)
                .into_iter()
                .flatten()
                .filter_map(Result::ok)
        };
        for folder in inside(own).map(|entry| entry.path()) {
            if live.contains(&folder) {
                continue;
            }
            let left: Vec<PathBuf> = inside(&folder)
                .filter(|e| e.file_name().to_string_lossy().starts_with(Self::STAGING))
                .map(|e| e.path())
                .collect();
            for staging in &left {
                if let Err(e) = fs::remove_dir_all(staging) {
                    curia::warn!("a left clone folder stays", { error: e.to_string() });
                }
            }
            // Only an empty folder can go this way.
            if !left.is_empty() {
                let _ = fs::remove_dir(&folder);
            }
        }
    }

    // Puts a repo whose folder is ready into the list. The caller holds the lock of the list.
    async fn list_new(
        &self,
        mut id: String,
        root: PathBuf,
        token: Option<String>,
        sync: bool,
        stop: Option<&StopFlag>,
    ) -> Result<Repo, anyhow::Error> {
        let mut repos = self.stored()?;
        // A folder that was in the list before gets its id again, and with it its trash.
        if let Some(former) = self.removed()?.remove(&self.key(&root))
            && repos.iter().all(|repo| repo.id != former)
        {
            id = former;
        }
        let mut settings = RepoSettings::default();
        if sync && let Some(branch) = self.provisioner.remote_branch(&root).await? {
            settings.sync_on = true;
            settings.sync_branch = Some(branch);
        }
        // The last moment at which a cancel can still keep the repo out.
        if stop.is_some_and(StopFlag::is_stopped) {
            return Err(SyncError::Stopped.into());
        }
        if let Some(token) = token {
            self.tokens.set(&id, &token)?;
        }
        let repo = Repo {
            id,
            name: Self::name_of(&root),
            root: root.to_string_lossy().into_owned(),
            missing: false,
            settings,
        };
        repos.push(repo.clone());
        self.store_list(&repos)?;
        self.events.publish(AppEvent::RepoAdded {
            repo_id: repo.id.clone(),
        });
        Ok(repo)
    }

    fn name_of(root: &Path) -> String {
        root.file_name()
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned())
    }

    // Forgets the repo and its token. It touches no file of the repo.
    pub async fn remove(&self, repo_id: &str) -> Result<(), anyhow::Error> {
        let _changes = self.changes.lock().await;
        let mut repos = self.stored()?;
        if let Some(repo) = repos.iter().find(|repo| repo.id == repo_id) {
            let mut removed = self.removed()?;
            removed.insert(self.key(Path::new(&repo.root)), repo.id.clone());
            self.store(Self::REMOVED, &removed)?;
        }
        repos.retain(|repo| repo.id != repo_id);
        self.store_list(&repos)?;
        self.disk.lock().remove(repo_id);
        self.events.publish(AppEvent::RepoRemoved {
            repo_id: repo_id.to_string(),
        });
        self.tokens.delete(repo_id)
    }

    pub async fn update(
        &self,
        repo_id: &str,
        name: String,
        mut settings: RepoSettings,
    ) -> Result<Repo, anyhow::Error> {
        let _changes = self.changes.lock().await;
        let mut repos = self.stored()?;
        let Some(repo) = repos.iter_mut().find(|repo| repo.id == repo_id) else {
            anyhow::bail!("there is no repo with that id");
        };
        RepoPath::new(&settings.inbox_folder)?.check_portable()?;
        if name.trim().is_empty() {
            anyhow::bail!("a repo needs a name");
        }
        // Sync works only on the branch that was active when it was turned on.
        if settings.sync_on && !repo.settings.sync_on {
            settings.sync_branch = self
                .provisioner
                .current_branch(Path::new(&repo.root))
                .await?;
        }
        repo.name = name;
        repo.settings = settings;
        repo.missing = !Path::new(&repo.root).is_dir();
        let updated = repo.clone();
        self.store_list(&repos)?;
        self.events.publish(AppEvent::RepoUpdated {
            repo_id: repo_id.to_string(),
        });
        Ok(updated)
    }

    // A value of None removes the token.
    pub async fn set_token(
        &self,
        repo_id: &str,
        token: Option<String>,
    ) -> Result<(), anyhow::Error> {
        let _changes = self.changes.lock().await;
        self.root(repo_id)?;
        match token {
            Some(token) => self.tokens.set(repo_id, &token),
            None => self.tokens.delete(repo_id),
        }
    }

    // Read for each request of a page, on a blocking thread. A file that cannot be read is off.
    pub fn external_content(&self) -> bool {
        matches!(
            self.load::<AppSettings>(Self::SETTINGS),
            Ok(Some(settings)) if settings.external_content
        )
    }

    pub async fn app_settings(&self) -> Result<AppSettings, anyhow::Error> {
        Ok(self.load(Self::SETTINGS)?.unwrap_or_else(|| AppSettings {
            device_name: tauri_plugin_os::hostname(),
            ..AppSettings::default()
        }))
    }

    // What the setup step is filled with on a system that has git settings.
    pub async fn git_identity(&self) -> Result<GitIdentity, anyhow::Error> {
        Ok(tokio::task::spawn_blocking(SyncBackendType::system_identity).await?)
    }

    pub async fn set_app_settings(
        &self,
        settings: AppSettings,
    ) -> Result<AppSettings, anyhow::Error> {
        let _changes = self.changes.lock().await;
        self.store(Self::SETTINGS, &settings)?;
        Ok(settings)
    }

    pub fn root(&self, repo_id: &str) -> Result<PathBuf, anyhow::Error> {
        self.stored()?
            .into_iter()
            .find(|repo| repo.id == repo_id)
            .map(|repo| PathBuf::from(repo.root))
            .ok_or_else(|| anyhow::anyhow!("there is no repo with that id"))
    }

    pub fn is_own(&self, root: &Path) -> bool {
        self.place.is_own(root)
    }

    // The place for files that can be made again.
    pub fn cache_dir(&self) -> &Path {
        &self.paths.cache_dir
    }

    // What Folium last saw on disk.
    pub fn disk(&self) -> Arc<DiskState> {
        self.disk.clone()
    }

    // Every compare and write in a repo holds this lock: save, merge, create, rename, duplicate,
    // delete, attach, restore, sync and link updates. It is not re-entrant: never call a write
    // method of another service while holding it.
    pub fn write_lock(&self, repo_id: &str) -> Arc<tokio::sync::Mutex<()>> {
        self.locks.get(repo_id)
    }

    // Disk work with the write lock of the repo, on a thread that may block. The lock is held until
    // the work ends, also when the caller stops waiting.
    pub async fn on_disk<T: Send + 'static>(
        &self,
        repo_id: &str,
        action: impl FnOnce(OpenRepo) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let root = self.root(repo_id)?;
        let disk = self.disk();
        let id = repo_id.to_string();
        let held = self.write_lock(repo_id).lock_owned().await;
        tokio::task::spawn_blocking(move || {
            let _held = held;
            action(OpenRepo::new(id, PathGuard::new(root)?, disk))
        })
        .await?
    }

    // With the full folder of each repo, as it is now.
    pub(crate) fn stored(&self) -> Result<Vec<Repo>, anyhow::Error> {
        let mut repos: Vec<Repo> = self.load(Self::LIST)?.unwrap_or_default();
        for repo in &mut repos {
            repo.root = self
                .place
                .to_full(&repo.root)?
                .to_string_lossy()
                .into_owned();
        }
        Ok(repos)
    }

    fn store_list(&self, repos: &[Repo]) -> Result<(), anyhow::Error> {
        let mut repos = repos.to_vec();
        for repo in &mut repos {
            repo.root = self.place.to_stored(Path::new(&repo.root));
        }
        self.store(Self::LIST, &repos)
    }

    // The ids of the repos that were removed, by folder. A key of an older Folium is a full path
    // and gets the form of today.
    fn removed(&self) -> Result<BTreeMap<String, String>, anyhow::Error> {
        let removed: BTreeMap<String, String> = self.load(Self::REMOVED)?.unwrap_or_default();
        removed
            .into_iter()
            .map(|(key, id)| Ok((self.key(&self.place.to_full(&key)?), id)))
            .collect()
    }

    fn key(&self, root: &Path) -> String {
        let key = self.place.to_stored(&RootPlace::real(root));
        if cfg!(windows) {
            key.to_lowercase()
        } else {
            key
        }
    }

    // None when the file is not there. A damaged file is an error, so nothing writes over it.
    fn load<T: DeserializeOwned>(&self, name: &str) -> Result<Option<T>, anyhow::Error> {
        match fs::read(self.paths.data_dir.join(name)) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map(Some)
                .map_err(|e| anyhow::anyhow!("{name} is damaged: {e}")),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    fn store<T: Serialize>(&self, name: &str, value: &T) -> Result<(), anyhow::Error> {
        fs::create_dir_all(&self.paths.data_dir)?;
        let bytes = serde_json::to_vec_pretty(value)?;
        AtomicFile::write(&self.paths.data_dir.join(name), &bytes)
    }

    // A folder in the app data, for a device with no folder picker.
    fn own_root(&self, id: &str, name: &str) -> Result<PathBuf, anyhow::Error> {
        let folder = self.paths.data_dir.join(RootPlace::OWN).join(id);
        fs::create_dir_all(&folder)?;
        Ok(folder.join(name))
    }

    // The last part of an address, without anything that could be a token.
    fn name_in(url: &str) -> &str {
        let path = url.split(['?', '#']).next().unwrap_or(url);
        let last = path.trim_end_matches('/').rsplit('/').next().unwrap_or("");
        let name = last.strip_suffix(".git").unwrap_or(last);
        let usable = !name.contains(['@', ':'])
            && RepoPath::new(name)
                .and_then(|path| path.check_portable())
                .is_ok();
        if usable && !Self::is_staging(name) {
            name
        } else {
            Self::OWN_NAME
        }
    }

    // A folder of such a name counts as a clone that is not whole, and a start may remove it.
    fn is_staging(name: &str) -> bool {
        name.to_lowercase().starts_with(Self::STAGING)
    }

    // A full path that is not inside another repo and does not hold one.
    fn free_root(taken: &[PathBuf], raw: &str) -> Result<PathBuf, anyhow::Error> {
        let root: PathBuf = Path::new(raw).components().collect();
        if !root.is_absolute() {
            anyhow::bail!("the repo folder needs a full path");
        }
        if Self::is_staging(&Self::name_of(&root)) {
            anyhow::bail!(
                "a repo folder cannot have a name that starts with {}",
                Self::STAGING
            );
        }
        let real = RootPlace::real(&root);
        let taken = taken.iter().any(|other| {
            let other = RootPlace::real(other);
            real.starts_with(&other) || other.starts_with(&real)
        });
        if taken {
            anyhow::bail!("this folder is inside another repo of the list, or holds one");
        }
        Ok(root)
    }
}
