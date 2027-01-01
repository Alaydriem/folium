use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use common::errors::SyncError;
use common::request::AddRepo;
use common::structs::sync::backend::{CloneStep, CloneWatch, StopFlag};
use common::structs::{
    AppEvent, AppSettings, BackupRepo, BranchMissing, CloneOutcome, ClonePhase, FolderCheck,
    GitIdentity, NotebookPlace, Repo, RepoPath, RepoSettings, UsageEvent, WaitingRepo,
};
use common::traits::SyncBackend;
use serde::Serialize;
use serde::de::DeserializeOwned;
use tauri_plugin_curia::curia;
use uuid::Uuid;

use super::{BeforeSync, CloneBoard, CloneMeter, ListOrigin, PlaceFinder, RootPlace, WaitingClaim};
use crate::app_paths::AppPaths;
use crate::credentials::TokenStore;
use crate::events::EventBus;
use crate::services::backup::{BackupAddress, BackupService, BackupState};
use crate::services::files::{AtomicFile, DiskState, OpenRepo, PathGuard, RepoLocks};
use crate::services::outside::OutsideBoard;
use crate::services::relay::RelayAddress;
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
    backup: BackupService,
    outside: OutsideBoard,
    // The waiting repos that download now.
    claimed: parking_lot::Mutex<HashSet<String>>,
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
            backup: BackupService::new(paths.data_dir.clone(), provisioner.clone()),
            outside: OutsideBoard::new(paths.data_dir.clone()),
            claimed: parking_lot::Mutex::default(),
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
            .ok_or_else(|| anyhow::anyhow!("there is no notebook with that id"))
    }

    // A clone runs without the lock of the list, so that the other repos can still change.
    pub async fn add(&self, request: AddRepo) -> Result<Repo, anyhow::Error> {
        // For a clone: how it signs in.
        let login = match &request {
            AddRepo::Clone { url, token, .. } => Some(CloneLogin::of(url, token.as_deref())),
            _ => None,
        };
        let added = self.add_repo(request).await;
        if added.is_ok() {
            self.write_backup().await;
        }
        match login {
            Some(login) => added.map_err(|e| anyhow::anyhow!(StateText::clone_failure(&e, &login))),
            None => added,
        }
    }

    async fn add_repo(&self, request: AddRepo) -> Result<Repo, anyhow::Error> {
        // A second download of the same waiting repo would list it twice.
        let _claim = match &request {
            AddRepo::Clone {
                waiting: Some(id), ..
            } => Some(
                WaitingClaim::take(&self.claimed, id)
                    .ok_or_else(|| anyhow::anyhow!("This notebook is downloading already."))?,
            ),
            _ => None,
        };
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
            AddRepo::Open { root, sync, make } => {
                let root = Self::free_root(&taken, &root)?;
                if !root.is_dir() {
                    anyhow::bail!("there is no folder for the notebook there");
                }
                self.provisioner.open(&root, make).await?;
                self.list_new(id, root, None, sync, None, ListOrigin::Folder)
                    .await
            }
            AddRepo::New {
                root,
                name,
                dye,
                icon,
            } => {
                // Before any folder is made.
                let folder = name.as_deref().map(PlaceFinder::folder_name).transpose()?;
                let root = match root {
                    Some(root) => {
                        let root = Self::free_root(&taken, &root)?;
                        // The outer folder would keep the notebook as a link with no files.
                        if self.provisioner.inside_git(&root).await? {
                            anyhow::bail!(
                                "This folder is part of a larger git folder. Choose another place."
                            );
                        }
                        if !PlaceFinder::is_free(&root) {
                            anyhow::bail!("This folder has files already. Use Open a folder.");
                        }
                        root
                    }
                    None => self.own_root(&id, folder.as_deref().unwrap_or(Self::OWN_NAME))?,
                };
                self.provisioner.init(&root).await?;
                let origin = ListOrigin::Made { name, dye, icon };
                self.list_new(id, root, None, false, None, origin).await
            }
            AddRepo::Clone {
                url,
                root,
                token,
                clone_id,
                sync,
                waiting,
            } => {
                // A row can stay when the write that takes it away failed.
                if let Some(id) = &waiting
                    && repos.iter().any(|repo| &repo.id == id)
                {
                    self.stop_waiting(id);
                    anyhow::bail!("This notebook is not waiting any more.");
                }
                let wanted = match waiting {
                    Some(id) => Some(
                        self.backup
                            .waiting()?
                            .into_iter()
                            .find(|repo| repo.id == id)
                            .ok_or_else(|| {
                                anyhow::anyhow!("This notebook is not waiting any more.")
                            })?,
                    ),
                    None => None,
                };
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
                    wanted
                        .as_ref()
                        .map_or_else(|| Self::name_of(&root), |repo| repo.name.clone()),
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
                let started = Instant::now();
                let cloned = self
                    .provisioner
                    .clone_branch(
                        &url,
                        &root,
                        token.as_deref(),
                        wanted.as_ref().and_then(|repo| repo.branch.clone()),
                        watch,
                    )
                    .await;
                meter.finish();
                let (seconds, size) = (started.elapsed().as_secs(), meter.bytes());
                if cloned.is_err()
                    && own
                    && let Some(folder) = root.parent()
                {
                    // Only an empty folder can go this way.
                    let _ = fs::remove_dir(folder);
                }
                let token = match cloned {
                    Ok(token) => token,
                    Err(e) => {
                        self.tell_clone(seconds, size, Some(&e));
                        return Err(e);
                    }
                };
                let _changes = self.changes.lock().await;
                let stop = ticket.stop();
                let origin = wanted
                    .as_ref()
                    .map_or(ListOrigin::Folder, ListOrigin::Waiting);
                let listed = self
                    .list_new(id, root.clone(), token, sync, Some(&stop), origin)
                    .await;
                self.tell_clone(seconds, size, listed.as_ref().err());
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

    // One usage event for a clone whose transfer was started.
    fn tell_clone(&self, seconds: u64, size: u64, error: Option<&anyhow::Error>) {
        let kind = error.and_then(|e| e.downcast_ref::<SyncError>());
        // A chosen folder with files is refused before anything is asked of the server.
        if size == 0 && matches!(kind, Some(SyncError::NotEmpty)) {
            return;
        }
        let outcome = match error {
            Some(_) => CloneOutcome::of(kind),
            None => CloneOutcome::Worked,
        };
        self.events
            .publish(AppEvent::Usage(UsageEvent::NotebookCloned {
                seconds,
                size,
                outcome,
            }));
    }

    // What the folder is, so that the page asks before the add. A folder that cannot be read
    // says no, and the add then says why.
    pub async fn look_at_folder(&self, root: &str) -> FolderCheck {
        let root = Path::new(root);
        FolderCheck {
            git: self.provisioner.is_git(root).await,
            remote: matches!(self.provisioner.remote_branch(root).await, Ok(Some(_))),
            inside: self.provisioner.inside_git(root).await.unwrap_or(false),
        }
    }

    // The folder that a new notebook of this name gets. None for a parent: Documents.
    pub async fn notebook_place(
        &self,
        name: &str,
        parent: Option<&str>,
    ) -> Result<NotebookPlace, anyhow::Error> {
        let parent = parent.map_or_else(|| self.paths.documents_dir.clone(), PathBuf::from);
        let name = name.to_string();
        // The same folders that an add counts as taken.
        let mut listed: Vec<PathBuf> = self
            .stored()?
            .into_iter()
            .map(|repo| repo.root.into())
            .collect();
        listed.extend(self.clones.roots());
        tokio::task::spawn_blocking(move || PlaceFinder::find(&parent, &name, &listed)).await?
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
        let changes = self.changes.lock().await;
        let mut repos = self.stored()?;
        let Some(repo) = repos.iter_mut().find(|repo| repo.id == repo_id) else {
            anyhow::bail!("there is no notebook with that id");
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
        drop(changes);
        self.write_backup().await;
        Ok(Some(needed))
    }

    // Gives a repo with no address one, with its token, and turns sync on. A save that fails
    // changes nothing. The caller holds the gate of the repo.
    pub(crate) async fn connect(
        &self,
        repo_id: &str,
        address: &str,
        token: Option<&str>,
    ) -> Result<BeforeSync, anyhow::Error> {
        let changes = self.changes.lock().await;
        let mut repos = self.stored()?;
        let Some(repo) = repos.iter_mut().find(|repo| repo.id == repo_id) else {
            anyhow::bail!("there is no notebook with that id");
        };
        let root = PathBuf::from(&repo.root);
        let synced = repo.settings.sync_branch.clone();
        if self
            .provisioner
            .address(&root, synced.clone())
            .await?
            .is_some()
        {
            anyhow::bail!("This notebook has an address already.");
        }
        let Some(branch) = self.provisioner.current_branch(&root).await? else {
            anyhow::bail!("No branch is checked out.");
        };
        let mut before = BeforeSync {
            root: root.clone(),
            config: Vec::new(),
            sync_on: repo.settings.sync_on,
            sync_branch: synced.clone(),
            token: self.tokens.get(repo_id)?,
        };
        repo.settings.sync_on = true;
        repo.settings.sync_branch = Some(branch);
        // The token goes first, so that no address is ever saved without it. One that was
        // here already was not for this address.
        match token {
            Some(token) => self.tokens.set(repo_id, token)?,
            None => self.tokens.delete(repo_id)?,
        }
        match self
            .write_address(repo_id, &root, address, synced, Some(&repos))
            .await
        {
            Ok(config) => before.config = config,
            Err(e) => {
                self.put_token(repo_id, before.token.as_deref())?;
                return Err(e);
            }
        }
        curia::info!("a remote address was saved", { "repo_id": repo_id });
        self.events.publish(AppEvent::RepoUpdated {
            repo_id: repo_id.to_string(),
        });
        drop(changes);
        self.write_backup().await;
        Ok(before)
    }

    // Takes `connect` back. Each part is tried, also when one before it fails.
    pub(crate) async fn disconnect(
        &self,
        repo_id: &str,
        before: BeforeSync,
    ) -> Result<(), anyhow::Error> {
        let changes = self.changes.lock().await;
        let restored = {
            let _held = self.write_lock(repo_id).lock_owned().await;
            self.provisioner.forget_fetched(&before.root).await;
            self.provisioner
                .restore_config(&before.root, before.config)
                .await
        };
        let mut repos = self.stored()?;
        let mut kept = Ok(());
        // A repo that went meanwhile took its token with it.
        if let Some(repo) = repos.iter_mut().find(|repo| repo.id == repo_id) {
            repo.settings.sync_on = before.sync_on;
            repo.settings.sync_branch = before.sync_branch;
            kept = self
                .put_token(repo_id, before.token.as_deref())
                .and(self.store_list(&repos));
            self.events.publish(AppEvent::RepoUpdated {
                repo_id: repo_id.to_string(),
            });
        }
        drop(changes);
        self.write_backup().await;
        restored.and(kept)
    }

    fn put_token(&self, repo_id: &str, token: Option<&str>) -> Result<(), anyhow::Error> {
        match token {
            Some(token) => self.tokens.set(repo_id, token),
            None => self.tokens.delete(repo_id),
        }
    }

    // The config of the repo, and the list when the first address turns sync on: both or neither.
    // Gives the config from before.
    async fn write_address(
        &self,
        repo_id: &str,
        root: &Path,
        address: &str,
        synced: Option<String>,
        list: Option<&Vec<Repo>>,
    ) -> Result<Vec<u8>, anyhow::Error> {
        let _held = self.write_lock(repo_id).lock_owned().await;
        // The words of git can hold the address.
        let config = self
            .provisioner
            .set_address(root, address, synced)
            .await
            .map_err(|_| {
                anyhow::anyhow!("Folium could not write the address into this notebook.")
            })?;
        if let Some(repos) = list
            && let Err(e) = self.store_list(repos)
        {
            self.provisioner.restore_config(root, config).await?;
            return Err(e);
        }
        Ok(config)
    }

    // Turns the backup file on or off. It is on only where the system has a backup of apps.
    pub fn back_up(&self, on: bool) {
        self.backup.turn(on);
    }

    // On a phone with no list and no settings of its own, the backup file gives both. Runs
    // before anything reads them. A start that is cut off here does it again.
    pub fn import_backup(&self) {
        if !self.backup.is_on() || self.holds(Self::LIST) || self.holds(Self::SETTINGS) {
            return;
        }
        if let Err(e) = self.import() {
            self.backup.hold();
            curia::warn!("the backup was not read", { "kind": BackupService::kind(&e) });
        }
    }

    fn import(&self) -> Result<(), anyhow::Error> {
        let file = match self.backup.state()? {
            BackupState::Read(file) => file,
            BackupState::None => return Ok(()),
            BackupState::Damaged | BackupState::Later => {
                curia::warn!("the backup cannot be read by this version");
                return Ok(());
            }
        };
        let mut ids = HashSet::new();
        let waiting: Vec<BackupRepo> = file
            .repos
            .into_iter()
            .filter_map(Self::usable)
            .filter(|repo| ids.insert(repo.id.clone()))
            .collect();
        self.backup.store_waiting(&waiting)?;
        // Last, because a start with settings does not read the backup again.
        let kept = file.settings;
        let settings = AppSettings {
            device_name: tauri_plugin_os::hostname(),
            author_name: kept.author_name,
            author_email: kept.author_email,
            show_marks: kept.show_marks,
            external_content: kept.external_content,
            relay_address: kept
                .relay_address
                .and_then(|address| RelayAddress::check(&address).ok()),
            ..AppSettings::default()
        };
        self.store(Self::SETTINGS, &settings)?;
        curia::info!("the backup was read", { "count": waiting.len() });
        Ok(())
    }

    // The file comes from outside this run, so nothing in it is taken on trust.
    fn usable(mut repo: BackupRepo) -> Option<BackupRepo> {
        repo.address = BackupAddress::of(&repo.address)?;
        // The id names files and folders on this phone.
        if !Uuid::parse_str(&repo.id).is_ok_and(|id| id.to_string() == repo.id) {
            return None;
        }
        if repo.name.trim().is_empty() {
            repo.name = Self::name_in(&repo.address).to_string();
        }
        let inbox = RepoPath::new(&repo.inbox_folder).and_then(|path| path.check_portable());
        if inbox.is_err() {
            repo.inbox_folder = RepoSettings::default().inbox_folder;
        }
        Some(repo)
    }

    fn holds(&self, name: &str) -> bool {
        self.paths.data_dir.join(name).is_file()
    }

    // At a start: a download that was cut off between the list and the waiting list is finished,
    // and the file is written, which a phone from before has none of.
    pub async fn settle_backup(&self) {
        if !self.backup.is_on() {
            return;
        }
        {
            let _changes = self.changes.lock().await;
            match self.stored() {
                Ok(repos) => {
                    for repo in repos {
                        self.stop_waiting(&repo.id);
                    }
                }
                Err(e) => {
                    curia::warn!("the list was not read", { "kind": BackupService::kind(&e) })
                }
            }
        }
        // A phone with nothing of its own leaves a file that it could not read as it is.
        if self.holds(Self::LIST)
            || self.holds(Self::SETTINGS)
            || self.backup.waiting_path().exists()
        {
            self.write_backup().await;
        }
    }

    // Takes a repo out of the waiting list. The caller holds the lock of the list. A write that
    // fails is done again at the next start.
    fn stop_waiting(&self, id: &str) {
        let taken = self.backup.waiting().and_then(|mut waiting| {
            let before = waiting.len();
            waiting.retain(|repo| repo.id != id);
            if waiting.len() == before {
                return Ok(false);
            }
            self.backup.store_waiting(&waiting)?;
            Ok(true)
        });
        match taken {
            Ok(true) => self.events.publish(AppEvent::WaitingChanged),
            Ok(false) => {}
            Err(e) => curia::warn!("the waiting list was not written", {
                "repo_id": id,
                "kind": BackupService::kind(&e),
            }),
        }
    }

    pub async fn waiting(&self) -> Result<Vec<WaitingRepo>, anyhow::Error> {
        Ok(self
            .backup
            .waiting()?
            .into_iter()
            .map(|repo| WaitingRepo {
                id: repo.id,
                name: repo.name,
                address: repo.address,
                color: repo.color,
                dye: repo.dye,
                icon: repo.icon,
            })
            .collect())
    }

    // Removes a repo from the waiting list. Nothing on a server changes.
    pub async fn remove_waiting(&self, id: &str) -> Result<(), anyhow::Error> {
        if !self.backup.is_on() {
            return Ok(());
        }
        let changes = self.changes.lock().await;
        let mut waiting = self.backup.waiting()?;
        waiting.retain(|repo| repo.id != id);
        self.backup.store_waiting(&waiting)?;
        self.events.publish(AppEvent::WaitingChanged);
        drop(changes);
        self.write_backup().await;
        Ok(())
    }

    // Never fails the action that made the change. It takes no lock of the list, because it
    // reads the git config of each repo.
    async fn write_backup(&self) {
        if !self.backup.may_write() {
            return;
        }
        let _writing = self.backup.writing().await;
        // The waiting list is read first: a repo that is listed meanwhile is then in both.
        let written = async {
            let waiting = self.backup.waiting()?;
            let repos = self.stored()?;
            let settings = self.load(Self::SETTINGS)?.unwrap_or_default();
            self.backup.write(&repos, waiting, settings).await?;
            Ok::<_, anyhow::Error>(())
        }
        .await;
        if let Err(e) = written {
            curia::warn!("the backup was not written", { "kind": BackupService::kind(&e) });
        }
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
        origin: ListOrigin<'_>,
    ) -> Result<Repo, anyhow::Error> {
        let (wanted, made) = match origin {
            ListOrigin::Folder => (None, None),
            ListOrigin::Made { name, dye, icon } => (None, Some((name, dye, icon))),
            ListOrigin::Waiting(repo) => (Some(repo), None),
        };
        let mut repos = self.stored()?;
        // A waiting repo keeps its id, by which a start knows that it is in the list. A folder
        // that was in the list before gets its id again, and with it its trash.
        if let Some(wanted) = wanted {
            id = wanted.id.clone();
        } else if let Some(former) = self.removed()?.remove(&self.key(&root))
            && repos.iter().all(|repo| repo.id != former)
        {
            id = former;
        }
        let mut settings = wanted.map_or_else(RepoSettings::default, |wanted| RepoSettings {
            color: wanted.color,
            dye: wanted.dye.clone(),
            icon: wanted.icon.clone(),
            sync_on: false,
            sync_branch: None,
            sync_idle_secs: RepoSettings::move_pause(wanted.sync_idle_secs, wanted.pause_moved),
            commit_message: wanted.commit_message.clone(),
            deletion_limit: wanted.deletion_limit,
            inbox_folder: wanted.inbox_folder.clone(),
            ..RepoSettings::default()
        });
        let mut given_name = None;
        if let Some((name, dye, icon)) = made {
            given_name = name;
            settings.follow_dye(dye);
            settings.icon = icon;
        }
        // A waiting repo keeps the switch that the backup holds.
        let branch = match wanted {
            Some(wanted) if wanted.sync_on => self.provisioner.remote_branch(&root).await?,
            Some(_) => None,
            None => self.provisioner.added_branch(&root, sync).await?,
        };
        if let Some(branch) = branch {
            settings.sync_on = true;
            settings.sync_branch = Some(branch);
        }
        // Read before the repo is listed, so that nothing can fail after it.
        let used = match wanted {
            Some(_) => self.provisioner.current_branch(&root).await?,
            None => None,
        };
        // The last moment at which a cancel can still keep the repo out.
        if stop.is_some_and(StopFlag::is_stopped) {
            return Err(SyncError::Stopped.into());
        }
        if let Some(token) = token {
            self.tokens.set(&id, &token)?;
        }
        let repo = Repo {
            id,
            name: wanted
                .map(|wanted| wanted.name.clone())
                .or(given_name)
                .unwrap_or_else(|| Self::name_of(&root)),
            root: root.to_string_lossy().into_owned(),
            missing: false,
            settings,
        };
        repos.push(repo.clone());
        self.store_list(&repos)?;
        self.events.publish(AppEvent::RepoAdded {
            repo_id: repo.id.clone(),
        });
        if let Some(wanted) = wanted {
            self.stop_waiting(&repo.id);
            if let Some(branch) = &wanted.branch
                && used.as_ref() != Some(branch)
            {
                self.events.publish(AppEvent::BranchMissing(BranchMissing {
                    repo_id: repo.id.clone(),
                    wanted: branch.clone(),
                    used,
                }));
            }
        }
        Ok(repo)
    }

    fn name_of(root: &Path) -> String {
        root.file_name()
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned())
    }

    // Forgets the repo and its token. It touches no file of the repo.
    pub async fn remove(&self, repo_id: &str) -> Result<(), anyhow::Error> {
        let changes = self.changes.lock().await;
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
        let forgotten = self.tokens.delete(repo_id);
        drop(changes);
        self.write_backup().await;
        forgotten
    }

    pub async fn update(
        &self,
        repo_id: &str,
        name: String,
        mut settings: RepoSettings,
    ) -> Result<Repo, anyhow::Error> {
        let changes = self.changes.lock().await;
        let mut repos = self.stored()?;
        let Some(repo) = repos.iter_mut().find(|repo| repo.id == repo_id) else {
            anyhow::bail!("there is no notebook with that id");
        };
        RepoPath::new(&settings.inbox_folder)?.check_portable()?;
        if name.trim().is_empty() {
            anyhow::bail!("a notebook needs a name");
        }
        // Sync works only on the branch that was active when it was turned on.
        if settings.sync_on && !repo.settings.sync_on {
            settings.sync_branch = self
                .provisioner
                .current_branch(Path::new(&repo.root))
                .await?;
        }
        // Values of a later version are those of the list, not of the page.
        settings.other = std::mem::take(&mut repo.settings.other);
        // The page never sees the mark.
        settings.pause_moved = true;
        if settings.dye != repo.settings.dye {
            let dye = settings.dye.take();
            settings.follow_dye(dye);
        }
        repo.name = name;
        repo.settings = settings;
        repo.missing = !Path::new(&repo.root).is_dir();
        let updated = repo.clone();
        self.store_list(&repos)?;
        self.events.publish(AppEvent::RepoUpdated {
            repo_id: repo_id.to_string(),
        });
        drop(changes);
        self.write_backup().await;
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

    // Read on a blocking thread. A file that cannot be read trusts no folder.
    pub fn trusted_folders(&self) -> Vec<String> {
        self.load::<AppSettings>(Self::SETTINGS)
            .ok()
            .flatten()
            .map_or_else(Vec::new, |settings| settings.trusted_folders)
    }

    // A file that cannot be read gives the default.
    pub fn keeps_running(&self) -> bool {
        match self.load::<AppSettings>(Self::SETTINGS) {
            Ok(Some(settings)) => settings.keep_running,
            _ => AppSettings::default().keep_running,
        }
    }

    pub async fn app_settings(&self) -> Result<AppSettings, anyhow::Error> {
        self.saved_settings()
    }

    // For a caller that runs before the async runtime is in use.
    pub fn saved_settings(&self) -> Result<AppSettings, anyhow::Error> {
        Ok(self.load(Self::SETTINGS)?.unwrap_or_else(|| AppSettings {
            device_name: tauri_plugin_os::hostname(),
            ..AppSettings::default()
        }))
    }

    // Whether this device syncs no notebook at all. A file that cannot be read stops nothing.
    pub fn sync_paused(&self) -> bool {
        self.load::<AppSettings>(Self::SETTINGS)
            .ok()
            .flatten()
            .is_some_and(|settings| settings.sync_paused)
    }

    // What the setup step is filled with on a system that has git settings.
    pub async fn git_identity(&self) -> Result<GitIdentity, anyhow::Error> {
        Ok(tokio::task::spawn_blocking(SyncBackendType::system_identity).await?)
    }

    pub async fn set_app_settings(
        &self,
        settings: AppSettings,
    ) -> Result<AppSettings, anyhow::Error> {
        let changes = self.changes.lock().await;
        self.store(Self::SETTINGS, &settings)?;
        drop(changes);
        self.write_backup().await;
        Ok(settings)
    }

    pub fn root(&self, repo_id: &str) -> Result<PathBuf, anyhow::Error> {
        self.stored()?
            .into_iter()
            .find(|repo| repo.id == repo_id)
            .map(|repo| PathBuf::from(repo.root))
            .ok_or_else(|| anyhow::anyhow!("there is no notebook with that id"))
    }

    // The folder of a notebook, or else of an outside place. Only for what an outside file may do;
    // everything else asks `root`.
    pub fn place(&self, id: &str) -> Result<PathBuf, anyhow::Error> {
        self.root(id).or_else(|e| self.outside.top(id)?.ok_or(e))
    }

    pub fn outside(&self) -> &OutsideBoard {
        &self.outside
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
            let settings = &mut repo.settings;
            settings.sync_idle_secs =
                RepoSettings::move_pause(settings.sync_idle_secs, settings.pause_moved);
            settings.pause_moved = true;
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
            anyhow::bail!("the notebook folder needs a full path");
        }
        if Self::is_staging(&Self::name_of(&root)) {
            anyhow::bail!(
                "a notebook folder cannot have a name that starts with {}",
                Self::STAGING
            );
        }
        let real = RootPlace::real(&root);
        let taken = taken.iter().any(|other| {
            let other = RootPlace::real(other);
            real.starts_with(&other) || other.starts_with(&real)
        });
        if taken {
            anyhow::bail!("this folder is inside another notebook of the list, or holds one");
        }
        Ok(root)
    }
}
