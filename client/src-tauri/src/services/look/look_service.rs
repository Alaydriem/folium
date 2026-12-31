use std::sync::Arc;

use common::structs::{
    AppEvent, ChangeSource, FolderLookChange, LookChanged, LookData, RepoChanged, RepoPath,
};

use super::{LookFile, LookItems};
use crate::events::EventBus;
use crate::services::files::ItemFile;
use crate::services::repos::RepoService;

// The icons and colors of folders, the pins, the covers and the sets of a repo.
pub struct LookService {
    repos: Arc<RepoService>,
    events: EventBus,
}

impl LookService {
    pub fn new(repos: Arc<RepoService>, events: EventBus) -> Self {
        Self { repos, events }
    }

    pub fn new_shared(repos: Arc<RepoService>, events: EventBus) -> Arc<Self> {
        Arc::new(Self::new(repos, events))
    }

    // What the page must hear about a change of files, whoever made it.
    pub fn changed_by(changed: &RepoChanged) -> Option<LookChanged> {
        changed
            .paths
            .iter()
            .any(|path| path == LookFile::PATH)
            .then(|| LookChanged {
                repo_id: changed.repo_id.clone(),
            })
    }

    pub async fn get(&self, repo_id: &str) -> Result<LookData, anyhow::Error> {
        let (data, copy) = self
            .repos
            .on_disk(repo_id, |repo| LookFile::new(repo).read())
            .await?;
        if let Some(copy) = copy {
            self.changed(repo_id, vec![copy]);
        }
        Ok(data)
    }

    pub async fn set_folder(
        &self,
        repo_id: &str,
        change: FolderLookChange,
    ) -> Result<(), anyhow::Error> {
        let set = match &change {
            FolderLookChange::Icon { path, icon } => icon.map(|_| path.clone()),
            FolderLookChange::Color { path, color } => color.map(|_| path.clone()),
            FolderLookChange::Hidden { path, hidden } => hidden.then(|| path.clone()),
        };
        self.change(repo_id, set.into_iter().collect(), move |items| {
            items.set_folder(change)
        })
        .await
    }

    pub async fn set_pin(
        &self,
        repo_id: &str,
        path: RepoPath,
        pinned: bool,
    ) -> Result<(), anyhow::Error> {
        let set = pinned.then(|| path.clone()).into_iter().collect();
        self.change(repo_id, set, move |items| {
            items.set_pin(&path, pinned);
            Ok(())
        })
        .await
    }

    pub async fn set_cover(
        &self,
        repo_id: &str,
        path: RepoPath,
        cover: Option<RepoPath>,
    ) -> Result<(), anyhow::Error> {
        let set = match &cover {
            Some(cover) => vec![path.clone(), cover.clone()],
            None => Vec::new(),
        };
        self.change(repo_id, set, move |items| {
            items.set_cover(&path, cover.as_ref());
            Ok(())
        })
        .await
    }

    pub async fn mark_set(
        &self,
        repo_id: &str,
        path: RepoPath,
        marked: bool,
    ) -> Result<(), anyhow::Error> {
        let set = marked.then(|| path.clone()).into_iter().collect();
        self.change(repo_id, set, move |items| {
            items.mark_set(&path, marked);
            Ok(())
        })
        .await
    }

    // The cover is a file below the folder. None takes it away.
    pub async fn choose_set_cover(
        &self,
        repo_id: &str,
        path: RepoPath,
        cover: Option<RepoPath>,
    ) -> Result<(), anyhow::Error> {
        if let Some(cover) = cover.clone() {
            let below = ItemFile::below(cover.as_str(), &path).is_some_and(|rest| !rest.is_empty());
            let is_file = self
                .repos
                .on_disk(repo_id, move |repo| {
                    Ok(repo.guard.target(&cover)?.is_file())
                })
                .await?;
            if !below || !is_file {
                anyhow::bail!("the cover of a set is a file in its folder");
            }
        }
        let set = match &cover {
            Some(cover) => vec![path.clone(), cover.clone()],
            None => Vec::new(),
        };
        self.change(repo_id, set, move |items| {
            items.choose_set_cover(&path, cover.as_ref())
        })
        .await
    }

    // `set` holds the paths that the file will name. A link that leaves the repo is refused.
    async fn change(
        &self,
        repo_id: &str,
        set: Vec<RepoPath>,
        action: impl FnOnce(&mut LookItems) -> Result<(), anyhow::Error> + Send + 'static,
    ) -> Result<(), anyhow::Error> {
        let wrote = self
            .repos
            .on_disk(repo_id, move |repo| {
                for path in &set {
                    repo.guard.entry(path)?;
                }
                LookFile::new(repo).change(action)
            })
            .await?;
        if !wrote.is_empty() {
            self.changed(repo_id, wrote);
        }
        Ok(())
    }

    // So that the sync and the page see the new look.
    fn changed(&self, repo_id: &str, paths: Vec<String>) {
        self.events.publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: repo_id.to_string(),
            paths,
            source: ChangeSource::Action,
        }));
    }
}
