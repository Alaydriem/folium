use std::sync::Arc;

use common::structs::{
    AppEvent, ChangeSource, GraphData, GraphLayout, GraphLayoutChange, RepoChanged,
};

use super::LayoutFile;
use crate::events::EventBus;
use crate::services::links::{LinkService, RepoIndex};
use crate::services::repos::RepoService;

pub struct GraphService {
    repos: Arc<RepoService>,
    links: Arc<LinkService>,
    events: EventBus,
}

impl GraphService {
    pub fn new(repos: Arc<RepoService>, links: Arc<LinkService>, events: EventBus) -> Self {
        Self {
            repos,
            links,
            events,
        }
    }

    pub fn new_shared(
        repos: Arc<RepoService>,
        links: Arc<LinkService>,
        events: EventBus,
    ) -> Arc<Self> {
        Arc::new(Self::new(repos, links, events))
    }

    // Waits for the first build of the index.
    pub async fn data(&self, repo_id: &str) -> Result<GraphData, anyhow::Error> {
        self.links
            .index()
            .ask(repo_id, None, RepoIndex::graph)
            .await
    }

    pub async fn layout(&self, repo_id: &str) -> Result<GraphLayout, anyhow::Error> {
        let (layout, copied) = self
            .repos
            .on_disk(repo_id, |repo| LayoutFile::new(repo).read())
            .await?;
        if let Some(copy) = layout.damaged_copy.clone().filter(|_| copied) {
            self.changed(repo_id, vec![copy]);
        }
        Ok(layout)
    }

    // Changes the file as it is on disk now.
    pub async fn change_layout(
        &self,
        repo_id: &str,
        change: GraphLayoutChange,
    ) -> Result<(), anyhow::Error> {
        let wrote = self
            .repos
            .on_disk(repo_id, move |repo| LayoutFile::new(repo).change(change))
            .await?;
        if !wrote.is_empty() {
            self.changed(repo_id, wrote);
        }
        Ok(())
    }

    // So that the sync sees the new layout.
    fn changed(&self, repo_id: &str, paths: Vec<String>) {
        self.events.publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: repo_id.to_string(),
            paths,
            source: ChangeSource::Action,
        }));
    }
}
