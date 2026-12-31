use std::fs;
use std::sync::Arc;
use std::time::Duration;

use common::request::SaveRequest;
use common::structs::{AppEvent, ChangeSource, RepoChanged};
use folium_lib::services::outside::OutsideWatcher;
use tokio::sync::broadcast::Receiver;
use tokio::time::timeout;

use super::soil_logger::SoilLogger;
use crate::services::files::fixture::Fixture;

// One watched file of an outside folder.
struct Watched {
    soil: SoilLogger,
    watcher: Arc<OutsideWatcher>,
    events: Receiver<AppEvent>,
}

impl Watched {
    async fn new() -> Self {
        let soil = SoilLogger::new(&[("docs/other.md", "other\n")]);
        let watcher = OutsideWatcher::new_shared(
            soil.base.repos.clone(),
            soil.base.events.clone(),
            soil.base.shutdown.clone(),
        );
        let events = soil.base.events.subscribe();
        let watched = Self {
            soil,
            watcher,
            events,
        };
        watched.watch(true).await;
        watched
    }

    async fn watch(&self, on: bool) {
        let note = SoilLogger::path(SoilLogger::NOTE);
        self.watcher.watch(&self.soil.id, note, on).await.unwrap();
    }

    // By another program.
    fn write(&self, path: &str, text: &str) {
        SoilLogger::put(&self.soil.top, path, text);
    }

    // The changes that arrive until nothing more comes for a while.
    async fn changes(&mut self) -> Vec<RepoChanged> {
        let mut found = Vec::new();
        while let Ok(Ok(event)) = timeout(Duration::from_millis(1500), self.events.recv()).await {
            match event {
                AppEvent::OutsideChanged(changed) => found.push(changed),
                other => panic!("{other:?}"),
            }
        }
        found
    }

    fn told(&self) -> RepoChanged {
        RepoChanged {
            repo_id: self.soil.id.clone(),
            paths: vec![SoilLogger::NOTE.to_string()],
            source: ChangeSource::Outside,
        }
    }

    async fn save(&self) {
        let files = &self.soil.base.files;
        let path = SoilLogger::path(SoilLogger::NOTE);
        let document = files.open(&self.soil.id, path.clone()).await.unwrap();
        let request = SaveRequest {
            path,
            base_version: document.version,
            edits: vec![Fixture::edit(0, 0, "more ")],
        };
        files.save(&self.soil.id, request).await.unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_write_by_another_program_is_told() {
    let mut watched = Watched::new().await;

    watched.write(SoilLogger::NOTE, "# Soil logger, changed\n");
    assert_eq!(watched.changes().await, [watched.told()]);

    fs::remove_file(watched.soil.top.join("docs").join("README.md")).unwrap();
    assert_eq!(watched.changes().await, [watched.told()]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_save_by_folium_is_not_told() {
    let mut watched = Watched::new().await;

    watched.save().await;

    assert_eq!(watched.changes().await, []);
    watched.write(SoilLogger::NOTE, "# Soil logger, changed again\n");
    assert_eq!(watched.changes().await, [watched.told()]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_of_another_file_is_not_told() {
    let mut watched = Watched::new().await;

    watched.write("docs/other.md", "other, changed\n");
    watched.write("docs/new.md", "new\n");

    assert_eq!(watched.changes().await, []);
}

#[tokio::test(flavor = "multi_thread")]
async fn nothing_is_told_after_the_watch_ends() {
    let mut watched = Watched::new().await;
    watched.watch(false).await;

    watched.write(SoilLogger::NOTE, "# Soil logger, changed\n");

    assert_eq!(watched.changes().await, []);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_of_a_notebook_is_not_watched_here() {
    let watched = Watched::new().await;
    watched.soil.base.write("A.md", b"a");

    let answer = watched
        .watcher
        .watch(Fixture::REPO, Fixture::path("A.md"), true)
        .await;

    assert!(answer.is_err());
}
