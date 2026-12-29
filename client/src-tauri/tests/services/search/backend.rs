use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use folium_lib::services::index_store::{IndexFolder, NoteStamp};
use folium_lib::services::links::{IndexKeeper, RepoIndex};
use folium_lib::services::search::backend::{
    PlainBackend, SearchBackend, SearchBackendType, SearchText,
};
use folium_lib::services::search::{RepoSearch, TextFold};
use rusqlite::Connection;

use super::requests::Requests;
use crate::services::files::fixture::Fixture;

struct Backends;

impl Backends {
    // Both variants, empty.
    fn both() -> [SearchBackendType; 2] {
        let indexed = SearchBackendType::temporary();
        assert!(matches!(indexed, SearchBackendType::Fts5(_)));
        [indexed, SearchBackendType::Plain(PlainBackend::new())]
    }

    fn stamp(size: u64) -> NoteStamp {
        NoteStamp::new(size, 5, true)
    }

    fn text(path: &str, size: u64, text: &str) -> SearchText {
        SearchText {
            path: path.to_string(),
            stamp: Self::stamp(size),
            folded: Some(TextFold::fold(text)),
            page: None,
        }
    }

    fn holds(backend: &SearchBackendType, word: &str, path: &str) -> bool {
        let found = backend.can_hold(&TextFold::fold(word)).unwrap();
        found.contains(path)
    }
}

#[test]
fn a_file_that_holds_the_word_is_named() {
    for backend in Backends::both() {
        backend
            .put(&[
                Backends::text("A.md", 1, "Sow the \"Océane\" quincemarmal in q"),
                Backends::text("B.md", 1, "Nothing of it."),
            ])
            .unwrap();

        for word in [
            "q",
            "qu",
            "qui",
            "quincemarmal",
            "oceane",
            "Océ",
            "\"oce",
            "ane\"",
            "in q",
        ] {
            assert!(Backends::holds(&backend, word, "A.md"), "{word}");
        }
    }
}

#[test]
fn a_changed_text_is_found_by_its_new_words_and_a_forgotten_file_is_gone() {
    for backend in Backends::both() {
        backend.put(&[Backends::text("A.md", 1, "quince")]).unwrap();
        backend.put(&[Backends::text("A.md", 2, "walnut")]).unwrap();
        assert!(Backends::holds(&backend, "walnut", "A.md"));

        backend
            .forget(&["A.md".to_string(), "Never.md".to_string()])
            .unwrap();

        assert!(!Backends::holds(&backend, "walnut", "A.md"));
        let files = [("A.md".to_string(), Backends::stamp(2))];
        assert_eq!(backend.waiting(&files).unwrap(), ["A.md"]);
    }
}

#[test]
fn waiting_names_the_files_that_it_does_not_have_with_this_stamp() {
    for backend in Backends::both() {
        let by_name = SearchText {
            folded: None,
            ..Backends::text("Name.md", 1, "")
        };
        backend
            .put(&[
                Backends::text("Same.md", 1, "a"),
                Backends::text("Other.md", 1, "a"),
                Backends::text("Unsure.md", 1, "a"),
                by_name,
            ])
            .unwrap();
        let files = [
            ("Same.md".to_string(), Backends::stamp(1)),
            ("Other.md".to_string(), Backends::stamp(2)),
            ("Unsure.md".to_string(), NoteStamp::new(1, 5, false)),
            ("Name.md".to_string(), Backends::stamp(1)),
            ("New.md".to_string(), Backends::stamp(1)),
        ];

        assert_eq!(
            backend.waiting(&files).unwrap(),
            ["Other.md", "Unsure.md", "New.md"]
        );
    }
}

#[test]
fn the_page_text_is_given_back_or_left_to_be_read() {
    for backend in Backends::both() {
        let page = SearchText {
            page: Some("Bed map".to_string()),
            ..Backends::text("Bed.html", 1, "Bed map")
        };
        backend
            .put(&[page, Backends::text("A.md", 1, "a")])
            .unwrap();

        // A backend that keeps no text says None: the file is then read.
        let kept = matches!(backend, SearchBackendType::Fts5(_)).then_some("Bed map");
        assert_eq!(backend.page("Bed.html").unwrap().as_deref(), kept);
        assert_eq!(backend.page("A.md").unwrap(), None);
        assert_eq!(backend.page("Never.html").unwrap(), None);
    }
}

#[test]
fn every_file_it_has_is_named() {
    for backend in Backends::both() {
        let by_name = SearchText {
            folded: None,
            ..Backends::text("Name.md", 1, "")
        };
        backend
            .put(&[
                Backends::text("A.md", 1, "a"),
                by_name,
                Backends::text("Gone.md", 1, "a"),
            ])
            .unwrap();

        backend.forget(&["Gone.md".to_string()]).unwrap();

        let paths: Vec<String> = backend.paths().unwrap().into_iter().collect();
        assert_eq!(paths, ["A.md", "Name.md"]);
    }
}

// Notes that did not change for an hour, with the database files beside the repo.
struct Indexed {
    fixture: Fixture,
}

impl Indexed {
    fn new(notes: &[(&str, &str)]) -> Self {
        let fixture = Fixture::new();
        for (path, text) in notes {
            fixture.write(path, text.as_bytes());
            Self::age(&fixture, path);
        }
        Self { fixture }
    }

    fn garden() -> Self {
        Self::new(&[("A.md", "A quince."), ("B.md", "See [[A]].")])
    }

    fn age(fixture: &Fixture, path: &str) {
        let file = File::options()
            .write(true)
            .open(fixture.on_disk(path))
            .unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(3600))
            .unwrap();
    }

    // Spoils a page that only a question for a word reads.
    fn damage(file: &Path) {
        let number = |sql: &str| -> usize {
            let database = Connection::open(file).unwrap();
            database
                .query_row(sql, [], |row| row.get::<_, i64>(0))
                .unwrap() as usize
        };
        let size = number("PRAGMA page_size");
        let page = number("SELECT rootpage FROM sqlite_master WHERE name = 'texts_data'");
        let mut bytes = fs::read(file).unwrap();
        bytes[(page - 1) * size..page * size].fill(0x5a);
        fs::write(file, bytes).unwrap();
    }

    fn links_file(&self) -> PathBuf {
        self.fixture.dir.path().join("index").join("test.sqlite")
    }

    fn search_file(&self) -> PathBuf {
        SearchBackendType::file_beside(&self.links_file())
    }

    fn open(&self) -> RepoIndex {
        RepoIndex::open(&self.fixture.root, &self.links_file()).unwrap()
    }

    fn filled(index: &RepoIndex) {
        while index.index_text() {}
        assert_eq!(index.text_waiting(), 0);
    }

    fn hits(index: &RepoIndex, query: &str) -> Vec<String> {
        let mut search = RepoSearch::new(index, Fixture::REPO, &Requests::of(query));
        let hits = search.hits().into_iter();
        let mut found: Vec<String> = hits.map(|ranked| ranked.hit.path).collect();
        found.sort();
        found
    }
}

#[test]
fn a_damaged_search_database_is_made_again_without_reading_the_links() {
    let garden = Indexed::garden();
    Indexed::filled(&garden.open());
    fs::write(garden.search_file(), b"not a database").unwrap();

    let index = garden.open();

    assert_eq!(index.notes_read(), 0);
    assert_eq!(Indexed::hits(&index, "quince"), ["A.md"]);
    Indexed::filled(&index);
    assert_eq!(Indexed::hits(&index, "quince"), ["A.md"]);
    drop(index);
    let index = garden.open();
    assert_eq!(index.text_waiting(), 0);
}

#[test]
fn damage_that_a_question_meets_makes_the_search_database_again() {
    let garden = Indexed::garden();
    Indexed::filled(&garden.open());
    Indexed::damage(&garden.search_file());
    let index = garden.open();

    assert_eq!(Indexed::hits(&index, "quince"), ["A.md"]);
    assert!(!index.failed());
    assert_eq!(index.text_waiting(), 2);
    Indexed::filled(&index);
    assert_eq!(Indexed::hits(&index, "quince"), ["A.md"]);
}

#[test]
fn damaged_links_do_not_delete_the_search_database() {
    let garden = Indexed::garden();
    Indexed::filled(&garden.open());
    let mark = Connection::open(garden.search_file()).unwrap();
    mark.execute_batch("CREATE TABLE mark (x)").unwrap();
    drop(mark);
    fs::write(garden.links_file(), b"not a database").unwrap();

    let index = garden.open();
    assert_eq!(index.links("A.md").incoming.len(), 1);
    drop(index);

    let mark = Connection::open(garden.search_file()).unwrap();
    mark.query_row("SELECT count(*) FROM mark", [], |_| Ok(()))
        .unwrap();
}

#[test]
fn a_note_deleted_while_the_links_were_lost_leaves_nothing_in_the_search() {
    let garden = Indexed::garden();
    Indexed::filled(&garden.open());
    fs::remove_file(garden.fixture.on_disk("B.md")).unwrap();
    fs::write(garden.links_file(), b"not a database").unwrap();

    let index = garden.open();
    Indexed::filled(&index);
    drop(index);

    let search = SearchBackendType::open(&garden.search_file(), &garden.fixture.root);
    let paths: Vec<String> = search.paths().unwrap().into_iter().collect();
    assert_eq!(paths, ["A.md"]);
}

// The keeper as a start of the app makes it.
struct Kept;

impl Kept {
    fn start(fixture: &Fixture) -> Arc<IndexKeeper> {
        IndexKeeper::new_shared(fixture.repos.clone(), &fixture.events)
    }

    // Waits for the background, and gives how often a note was read.
    async fn filled(keeper: &IndexKeeper) -> u64 {
        for _ in 0..250 {
            let index = keeper.index(Fixture::REPO).await.unwrap();
            if index.text_waiting() == 0 {
                return index.notes_read();
            }
            drop(index);
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("the text was not sent to the search");
    }
}

#[tokio::test]
async fn a_search_database_made_again_is_filled_without_another_change() {
    let garden = Indexed::garden();
    let links_file = IndexFolder::new(garden.fixture.repos.clone()).file(Fixture::REPO);
    let file = SearchBackendType::file_beside(&links_file);
    let keeper = Kept::start(&garden.fixture);
    Kept::filled(&keeper).await;
    drop(keeper);
    let log = PathBuf::from(format!("{}-wal", file.display()));
    for _ in 0..250 {
        if !log.exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(!log.exists());
    Indexed::damage(&file);
    let keeper = Kept::start(&garden.fixture);
    assert_eq!(Kept::filled(&keeper).await, 0);

    let found = keeper
        .ask(Fixture::REPO, None, |index| index.candidates("quince"))
        .await
        .unwrap();

    assert!(found.contains(&"A.md".to_string()));
    for _ in 0..250 {
        let index = keeper.index(Fixture::REPO).await.unwrap();
        if index.notes_read() == 2 && index.text_waiting() == 0 {
            return;
        }
        drop(index);
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("the text was not sent to the new database");
}

#[test]
fn a_search_database_that_cannot_be_opened_still_answers() {
    let garden = Indexed::garden();
    fs::create_dir_all(garden.search_file().join("in the way")).unwrap();

    let index = garden.open();

    assert_eq!(Indexed::hits(&index, "quince"), ["A.md"]);
    Indexed::filled(&index);
    assert_eq!(Indexed::hits(&index, "quince"), ["A.md"]);
}

#[test]
fn a_note_that_changed_while_closed_is_found_by_its_new_words() {
    let garden = Indexed::garden();
    Indexed::filled(&garden.open());
    garden.fixture.write("A.md", b"A walnut.");

    let index = garden.open();

    assert_eq!(Indexed::hits(&index, "walnut"), ["A.md"]);
    assert_eq!(index.text_waiting(), 1);
    Indexed::filled(&index);
    assert_eq!(Indexed::hits(&index, "walnut"), ["A.md"]);
    assert!(Indexed::hits(&index, "quince").is_empty());
}

#[test]
fn an_index_file_of_the_old_version_loses_its_search_tables() {
    let garden = Indexed::garden();
    fs::create_dir_all(garden.links_file().parent().unwrap()).unwrap();
    let old = Connection::open(garden.links_file()).unwrap();
    old.execute_batch("CREATE TABLE texts (text); PRAGMA user_version = 1;")
        .unwrap();
    drop(old);

    drop(garden.open());

    let database = Connection::open(garden.links_file()).unwrap();
    let left: i64 = database
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE name LIKE 'text%'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(left, 0);
}

#[tokio::test]
async fn a_sweep_keeps_the_search_database_of_a_notebook_of_the_list_only() {
    let fixture = Fixture::new();
    let folder = IndexFolder::new(fixture.repos.clone());
    let kept = SearchBackendType::file_beside(&folder.file(Fixture::REPO));
    let gone = SearchBackendType::file_beside(&folder.file("another"));
    drop(SearchBackendType::open(&kept, &fixture.root));
    drop(SearchBackendType::open(&gone, &fixture.root));
    assert!(kept.exists() && gone.exists());
    assert!(kept.ends_with("test.search.sqlite"));

    folder.sweep().await;

    assert!(kept.exists());
    assert!(!gone.exists());
}
