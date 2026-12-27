use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use common::structs::RepoPath;
use folium_lib::services::artifacts::ArtifactStorage;
use tempfile::TempDir;

const DAY: u64 = 24 * 60 * 60 * 1000;

// A delay that no test reaches by accident: only `flush` writes.
const LATER: Duration = Duration::from_secs(600);

struct Stored {
    dir: TempDir,
}

impl Stored {
    fn new() -> Self {
        Self {
            dir: tempfile::tempdir().unwrap(),
        }
    }

    fn open(&self, delay: Duration) -> Arc<ArtifactStorage> {
        ArtifactStorage::new_shared(self.dir.path().join("storage"), delay)
    }

    // Stores `value` for the page and writes it.
    fn keep(&self, storage: &Arc<ArtifactStorage>, path: &str, value: &str) {
        storage
            .set("repo", &Self::page(path), "from".into(), Some(value.into()))
            .unwrap();
        storage.flush();
    }

    fn only_file(&self) -> PathBuf {
        let folder = self.dir.path().join("storage");
        let first = fs::read_dir(folder).unwrap().next().unwrap();
        first.unwrap().path()
    }

    fn page(path: &str) -> RepoPath {
        RepoPath::new(path).unwrap()
    }
}

#[test]
fn keeps_the_values_over_a_restart() {
    let stored = Stored::new();
    let page = Stored::page("art/page.html");
    let first = stored.open(LATER);

    first
        .set("repo", &page, "count".into(), Some("3".into()))
        .unwrap();
    first
        .set("repo", &page, "gone".into(), Some("x".into()))
        .unwrap();
    first.set("repo", &page, "gone".into(), None).unwrap();
    first.flush();

    let second = stored.open(LATER);
    let all = second.all("repo", &page).unwrap();
    assert_eq!(all.len(), 1);
    assert_eq!(all["count"], "3");
}

#[test]
fn each_artifact_of_each_repo_has_its_own_data() {
    let stored = Stored::new();
    let storage = stored.open(LATER);
    let page = Stored::page("art/page.html");

    storage
        .set("one", &page, "key".into(), Some("mine".into()))
        .unwrap();

    assert_eq!(storage.get("two", &page, "key").unwrap(), None);
    let other = Stored::page("art/other.html");
    assert!(storage.all("one", &other).unwrap().is_empty());
}

#[test]
fn many_writes_make_one_write_of_the_disk_with_the_last_value() {
    let stored = Stored::new();
    let storage = stored.open(Duration::from_millis(100));
    let page = Stored::page("page.html");

    for count in 0..500 {
        storage
            .set("repo", &page, "count".into(), Some(count.to_string()))
            .unwrap();
    }
    std::thread::sleep(Duration::from_millis(600));

    assert!(storage.writes() <= 3, "{} writes", storage.writes());
    let again = stored.open(LATER);
    assert_eq!(again.get("repo", &page, "count").unwrap().unwrap(), "499");
}

#[test]
fn refuses_more_than_one_megabyte_for_one_artifact() {
    let stored = Stored::new();
    let storage = stored.open(LATER);
    let page = Stored::page("page.html");
    let half = "x".repeat(ArtifactStorage::LIMIT / 2);

    storage
        .set("repo", &page, "a".into(), Some(half.clone()))
        .unwrap();
    assert!(
        storage
            .set("repo", &page, "b".into(), Some(half.clone()))
            .is_err()
    );
    assert_eq!(storage.get("repo", &page, "b").unwrap(), None);
    // The same key again takes no more room, and a removed key gives its room back.
    storage
        .set("repo", &page, "a".into(), Some(half.clone()))
        .unwrap();
    storage.set("repo", &page, "a".into(), None).unwrap();
    storage.set("repo", &page, "b".into(), Some(half)).unwrap();
}

#[test]
fn clear_removes_every_key() {
    let stored = Stored::new();
    let storage = stored.open(LATER);
    let page = Stored::page("page.html");

    storage
        .set("repo", &page, "a".into(), Some("1".into()))
        .unwrap();
    storage.flush();
    storage.clear("repo", &page).unwrap();
    storage.flush();

    assert!(stored.open(LATER).all("repo", &page).unwrap().is_empty());
}

#[test]
fn keeps_a_damaged_file_under_another_name_and_starts_empty() {
    let stored = Stored::new();
    let storage = stored.open(LATER);
    let page = Stored::page("page.html");
    stored.keep(&storage, "page.html", "1");
    let file = stored.only_file();
    fs::write(&file, b"{ not json").unwrap();

    let again = stored.open(LATER);
    assert!(again.all("repo", &page).unwrap().is_empty());
    again
        .set("repo", &page, "a".into(), Some("2".into()))
        .unwrap();
    again.flush();

    let copy = file.with_extension("json.damaged");
    assert_eq!(fs::read(copy).unwrap(), b"{ not json");
    let kept = stored.open(LATER).get("repo", &page, "a").unwrap();
    assert_eq!(kept.as_deref(), Some("2"));
}

#[test]
fn tries_a_failed_write_again() {
    let stored = Stored::new();
    let storage = stored.open(Duration::from_millis(50));
    let page = Stored::page("page.html");
    storage.all("repo", &page).unwrap();
    // A file where the folder must be, so that the write fails.
    let folder = stored.dir.path().join("storage");
    fs::write(&folder, b"in the way").unwrap();
    storage
        .set("repo", &page, "a".into(), Some("1".into()))
        .unwrap();
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(storage.writes(), 0);

    fs::remove_file(&folder).unwrap();
    std::thread::sleep(Duration::from_millis(1500));

    assert_eq!(storage.writes(), 1);
}

#[test]
fn the_data_moves_with_a_page_and_with_all_pages_of_a_folder() {
    let stored = Stored::new();
    let storage = stored.open(LATER);
    for path in [
        "art/page.html",
        "art/deep/two.html",
        "artful.html",
        "Case.html",
    ] {
        stored.keep(&storage, path, path);
    }

    let page = Stored::page;
    storage
        .moved("repo", &page("art"), &page("new/place"))
        .unwrap();
    storage
        .moved("repo", &page("Case.html"), &page("case.html"))
        .unwrap();

    let again = stored.open(LATER);
    for (path, value) in [
        ("new/place/page.html", Some("art/page.html")),
        ("new/place/deep/two.html", Some("art/deep/two.html")),
        ("artful.html", Some("artful.html")),
        ("case.html", Some("Case.html")),
        ("art/page.html", None),
        ("art/deep/two.html", None),
        ("Case.html", None),
    ] {
        let kept = again.get("repo", &page(path), "from").unwrap();
        assert_eq!(kept.as_deref(), value, "{path}");
    }
}

#[test]
fn a_page_that_arrives_does_not_read_the_data_of_one_that_is_gone() {
    let stored = Stored::new();
    let storage = stored.open(LATER);
    stored.keep(&storage, "gone.html", "old");

    storage
        .moved(
            "repo",
            &Stored::page("new.html"),
            &Stored::page("gone.html"),
        )
        .unwrap();

    let data = storage.all("repo", &Stored::page("gone.html")).unwrap();
    assert!(data.is_empty());
}

#[test]
fn removes_the_data_of_a_page_that_the_app_saw_missing_for_30_days() {
    let stored = Stored::new();
    let storage = stored.open(LATER);
    let root = stored.dir.path().join("repo");
    fs::create_dir_all(&root).unwrap();
    stored.keep(&storage, "page.html", "kept");
    let sweep = |day: u64| storage.sweep("repo", &root, day * DAY).unwrap();
    let kept = || {
        let page = Stored::page("page.html");
        stored.open(LATER).all("repo", &page).unwrap().len()
    };

    // A long absence counts as one day.
    sweep(1);
    sweep(500);
    assert_eq!(kept(), 1);
    // A repo folder that is not there counts nothing.
    let gone = stored.dir.path().join("not there");
    for day in 501..600 {
        storage.sweep("repo", &gone, day * DAY).unwrap();
    }
    assert_eq!(kept(), 1);
    // The page comes back, so the count starts again.
    for day in 501..525 {
        sweep(day);
    }
    fs::write(root.join("page.html"), b"x").unwrap();
    sweep(525);
    fs::remove_file(root.join("page.html")).unwrap();
    for day in 526..557 {
        sweep(day);
    }
    assert_eq!(kept(), 1);

    sweep(557);

    assert_eq!(kept(), 0);
}
