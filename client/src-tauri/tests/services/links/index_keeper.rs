use std::fs::File;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use common::structs::AppEvent;
use folium_lib::services::links::LinkService;
use folium_lib::services::read_notes::ReadNotes;
use rusqlite::Connection;

use super::links_fixture::LinksFixture;
use crate::services::files::fixture::Fixture;

impl LinksFixture {
    fn hour_ago() -> SystemTime {
        SystemTime::now() - Duration::from_secs(3600)
    }

    fn set_time(&self, path: &str, time: SystemTime) {
        let file = File::options()
            .write(true)
            .open(self.base.on_disk(path))
            .unwrap();
        file.set_modified(time).unwrap();
    }

    // Notes that did not change for an hour.
    fn old(notes: &[(&str, &str)]) -> Self {
        let fixture = Self::new(notes);
        for (path, _) in notes {
            fixture.set_time(path, Self::hour_ago());
        }
        fixture
    }

    // The service as a new start of the app makes it.
    fn started(&self) -> Arc<LinkService> {
        LinkService::new_shared(
            self.base.repos.clone(),
            self.base.files.clone(),
            self.base.events.clone(),
            self.base.shutdown.clone(),
            self.storage.clone(),
            self.base.data.clone(),
            ReadNotes::new_shared(
                self.base.repos.clone(),
                self.base.events.clone(),
                self.base.data.clone(),
                self.base.shutdown.clone(),
            ),
        )
    }

    fn database(&self, repo_id: &str) -> PathBuf {
        self.base
            .repos
            .cache_dir()
            .join("index")
            .join(format!("{repo_id}.sqlite"))
    }

    async fn until(what: &str, mut is_so: impl FnMut() -> bool) {
        for _ in 0..500 {
            if is_so() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("it did not come to this: {what}");
    }

    // Ends the service as the end of the app does.
    async fn end(&self, links: Arc<LinkService>) {
        drop(links);
        // SQLite removes this file when the last user of the database is gone.
        let log = PathBuf::from(format!("{}-wal", self.database(Fixture::REPO).display()));
        Self::until("the database is closed", || !log.exists()).await;
    }

    // How often a note was read, once nothing is left to read.
    async fn reads(links: &LinkService) -> u64 {
        for _ in 0..500 {
            let index = links.index().index(Fixture::REPO).await.unwrap();
            if index.text_waiting() == 0 {
                return index.notes_read();
            }
            drop(index);
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("the search index did not take in every note");
    }

    async fn went_to(links: &LinkService, path: &str) -> Vec<Option<String>> {
        let found = links.note_links(Fixture::REPO, Fixture::path(path)).await;
        let outgoing = found.unwrap().outgoing;
        outgoing.into_iter().map(|link| link.to_path).collect()
    }

    // The app ran once on these notes and ended.
    async fn known(notes: &[(&str, &str)]) -> Self {
        let fixture = Self::old(notes);
        let links = fixture.started();
        assert!(Self::reads(&links).await >= notes.len() as u64);
        fixture.end(links).await;
        fixture
    }

    // Damages one table of the database and asks a question.
    async fn repaired(table: &str) {
        let fixture = Self::known(&NOTES).await;
        let file = fixture.database(Fixture::REPO);
        let place = |sql: &str| -> i64 {
            let database = Connection::open(&file).unwrap();
            database.query_row(sql, [], |row| row.get(0)).unwrap()
        };
        let size = place("PRAGMA page_size") as usize;
        let page = place(&format!(
            "SELECT rootpage FROM sqlite_master WHERE name = '{table}'"
        )) as usize;
        let mut bytes = std::fs::read(&file).unwrap();
        bytes[(page - 1) * size..page * size].fill(0x5a);
        std::fs::write(&file, bytes).unwrap();
        let links = fixture.started();

        let found = links.note_links(Fixture::REPO, Fixture::path("B.md")).await;

        assert_eq!(found.unwrap().incoming.len(), 2);
        assert_eq!(LinksFixture::reads(&links).await, 6);
        fixture.end(links).await;
        let links = fixture.started();
        assert_eq!(Self::reads(&links).await, 0);
    }
}

const NOTES: [(&str, &str); 3] = [
    ("A.md", "See [[B]]."),
    ("B.md", "Plain."),
    ("c/C.md", "[[A]] and [[B]]"),
];

#[tokio::test]
async fn a_second_start_reads_no_unchanged_note() {
    let fixture = LinksFixture::known(&NOTES).await;
    fixture.base.write("Bad.md", b"\xff");
    fixture.set_time("Bad.md", LinksFixture::hour_ago());
    let links = fixture.started();
    assert_eq!(LinksFixture::reads(&links).await, 1);
    fixture.end(links).await;

    let links = fixture.started();

    assert_eq!(
        LinksFixture::went_to(&links, "c/C.md").await,
        [Some("A.md".to_string()), Some("B.md".to_string())]
    );
    // Not even the one that is not text.
    assert_eq!(LinksFixture::reads(&links).await, 0);
    assert_eq!(
        fixture.base.names(),
        ["A.md", "B.md", "Bad.md", "c/C.md"],
        "the index leaves nothing in the repo"
    );
}

#[tokio::test]
async fn coming_back_reads_no_unchanged_note() {
    let fixture = LinksFixture::known(&NOTES).await;
    let links = fixture.started();
    fixture.base.write("A.md", b"See [[C]] now.");
    fixture.set_time("A.md", LinksFixture::hour_ago());
    fixture.base.events.publish(AppEvent::Resumed);
    assert_eq!(
        LinksFixture::went_to(&links, "A.md").await,
        [Some("c/C.md".to_string())]
    );
    let before = LinksFixture::reads(&links).await;

    fixture.base.events.publish(AppEvent::Resumed);

    assert_eq!(LinksFixture::reads(&links).await, before);
}

#[tokio::test]
async fn what_changed_while_folium_was_closed_is_found() {
    let fixture = LinksFixture::known(&NOTES).await;
    fixture.base.write("A.md", b"See [[C]] and [[New]].");
    fixture.base.write("New.md", b"[[B]]");
    std::fs::remove_file(fixture.base.on_disk("B.md")).unwrap();

    let links = fixture.started();

    assert_eq!(
        LinksFixture::went_to(&links, "A.md").await,
        [Some("c/C.md".to_string()), Some("New.md".to_string())]
    );
    assert_eq!(LinksFixture::went_to(&links, "New.md").await, [None]);
    // Two notes, each for its links and for its text.
    assert_eq!(LinksFixture::reads(&links).await, 4);
}

#[tokio::test]
async fn an_edit_of_the_same_size_and_time_is_found() {
    let fixture = LinksFixture::old(&[("A.md", "[[B]]"), ("B.md", ""), ("C.md", "")]);
    let just_now = SystemTime::now();
    fixture.set_time("A.md", just_now);
    let links = fixture.started();
    assert_eq!(
        LinksFixture::went_to(&links, "A.md").await,
        [Some("B.md".to_string())]
    );
    LinksFixture::reads(&links).await;
    fixture.end(links).await;

    fixture.base.write("A.md", b"[[C]]");
    fixture.set_time("A.md", just_now);
    let links = fixture.started();

    assert_eq!(
        LinksFixture::went_to(&links, "A.md").await,
        [Some("C.md".to_string())]
    );
}

#[tokio::test]
async fn a_damaged_database_is_built_again() {
    let fixture = LinksFixture::known(&NOTES).await;
    let file = fixture.database(Fixture::REPO);
    let good = std::fs::read(&file).unwrap();
    let half = good[..good.len() / 2].to_vec();

    for damaged in [b"not a database".to_vec(), Vec::new(), half] {
        std::fs::write(&file, &damaged).unwrap();
        let links = fixture.started();

        let found = links.note_links(Fixture::REPO, Fixture::path("B.md")).await;

        assert_eq!(found.unwrap().incoming.len(), 2);
        assert_eq!(LinksFixture::reads(&links).await, 6);
        fixture.end(links).await;
        // The new one is on disk again.
        let links = fixture.started();
        assert_eq!(LinksFixture::reads(&links).await, 0);
        fixture.end(links).await;
    }
}

#[tokio::test]
async fn damage_inside_a_database_is_repaired_for_the_answer() {
    // The first is met when the database is opened, the second only by the question.
    for table in ["files", "links_by_name"] {
        LinksFixture::repaired(table).await;
    }
}

#[tokio::test]
async fn a_database_of_another_version_is_built_again() {
    let fixture = LinksFixture::known(&NOTES).await;
    let database = Connection::open(fixture.database(Fixture::REPO)).unwrap();
    database.execute("DELETE FROM links", []).unwrap();
    database
        .pragma_update(None, "user_version", 1_000_000)
        .unwrap();
    drop(database);

    let links = fixture.started();

    assert_eq!(
        LinksFixture::went_to(&links, "A.md").await,
        [Some("B.md".to_string())]
    );
}

#[tokio::test]
async fn forgetting_a_repo_removes_its_database() {
    let fixture = LinksFixture::known(&NOTES).await;
    let links = fixture.started();
    links.start().await;
    LinksFixture::reads(&links).await;
    let file = fixture.database(Fixture::REPO);
    assert!(file.exists());

    fixture.base.repos.remove(Fixture::REPO).await.unwrap();

    LinksFixture::until("no file is left", || {
        std::fs::read_dir(file.parent().unwrap()).unwrap().count() == 0
    })
    .await;
    assert_eq!(fixture.base.names().len(), NOTES.len());
}

#[tokio::test]
async fn a_start_removes_the_database_of_a_repo_that_is_not_in_the_list() {
    let fixture = LinksFixture::known(&NOTES).await;
    let other = fixture.database("another");
    std::fs::copy(fixture.database(Fixture::REPO), &other).unwrap();

    fixture.started().start().await;

    assert!(!other.exists());
    assert!(fixture.database(Fixture::REPO).exists());
}
