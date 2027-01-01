use std::sync::Arc;

use common::structs::{Link, NoteLinks};
use folium_lib::services::artifacts::ArtifactStorage;
use folium_lib::services::links::LinkService;
use folium_lib::services::read_notes::ReadNotes;

use crate::services::files::fixture::Fixture;

// The file fixture with the link service on top of it.
pub struct LinksFixture {
    pub base: Fixture,
    pub links: Arc<LinkService>,
    pub storage: Arc<ArtifactStorage>,
}

impl LinksFixture {
    pub fn new(notes: &[(&str, &str)]) -> Self {
        let base = Fixture::new();
        for (path, text) in notes {
            base.write(path, text.as_bytes());
        }
        let storage = ArtifactStorage::new_shared(
            base.dir.path().join("artifact_storage"),
            ArtifactStorage::DELAY,
        );
        let links = LinkService::new_shared(
            base.repos.clone(),
            base.files.clone(),
            base.events.clone(),
            base.shutdown.clone(),
            storage.clone(),
            base.data.clone(),
            ReadNotes::new_shared(
                base.repos.clone(),
                base.events.clone(),
                base.data.clone(),
                base.shutdown.clone(),
            ),
        );
        Self {
            base,
            links,
            storage,
        }
    }

    pub async fn of(&self, path: &str) -> NoteLinks {
        self.links
            .note_links(Fixture::REPO, Fixture::path(path))
            .await
            .unwrap()
    }

    pub async fn outgoing(&self, path: &str) -> Vec<Link> {
        self.of(path).await.outgoing
    }

    // The path each link of the note goes to, in the order of the text.
    pub async fn targets(&self, path: &str) -> Vec<Option<String>> {
        let links = self.outgoing(path).await;
        links.into_iter().map(|link| link.to_path).collect()
    }

    pub async fn resolved(&self, raw: &str, from: &str) -> Option<String> {
        self.links
            .resolve(Fixture::REPO, raw.to_string(), Fixture::path(from))
            .await
            .unwrap()
            .path
    }

    pub fn text(&self, path: &str) -> String {
        String::from_utf8(self.base.read(path)).unwrap()
    }
}
