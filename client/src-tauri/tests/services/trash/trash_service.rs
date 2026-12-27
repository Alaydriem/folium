use std::fs;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use common::structs::{AppEvent, ChangeSource};
use folium_lib::services::files::SetAside;

use crate::services::files::fixture::Fixture;

#[tokio::test]
async fn deleted_file_returns_with_same_bytes() {
    let fixture = Fixture::new();
    let bytes = b"\xef\xbb\xbfone\r\ntwo\nthree\r\xff";
    fixture.write("Box/A.md", bytes);

    let item = fixture
        .files
        .delete(Fixture::REPO, Fixture::path("Box/A.md"))
        .await
        .unwrap();
    assert!(!fixture.on_disk("Box/A.md").exists());
    assert_eq!(item.path, "Box/A.md");
    assert_eq!(item.size, bytes.len() as u64);
    assert_eq!(
        fixture.trash.list(Fixture::REPO).await.unwrap(),
        std::slice::from_ref(&item)
    );

    fs::remove_dir(fixture.on_disk("Box")).unwrap();
    let path = fixture.trash.restore(Fixture::REPO, &item.id).await;

    assert_eq!(path.unwrap(), "Box/A.md");
    assert_eq!(fixture.read("Box/A.md"), bytes);
    assert_eq!(fixture.trash.list(Fixture::REPO).await.unwrap(), []);
}

#[tokio::test]
async fn restore_does_not_overwrite_a_new_file_with_that_name() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"old");
    let item = fixture
        .trash
        .add(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();
    fixture.write("A.md", b"new");

    let path = fixture.trash.restore(Fixture::REPO, &item.id).await;

    assert_eq!(path.unwrap(), "A 2.md");
    assert_eq!(fixture.read("A.md"), b"new");
    assert_eq!(fixture.read("A 2.md"), b"old");
}

#[tokio::test]
async fn items_older_than_30_days_go() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"a");
    fixture.write("B.md", b"b");
    let first = fixture
        .trash
        .add(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();
    let day = 24 * 60 * 60 * 1000;

    for days in 1..=30 {
        fixture
            .trash
            .purge(Fixture::REPO, first.deleted_ms + days * day)
            .unwrap();
    }
    assert_eq!(fixture.trash.list(Fixture::REPO).await.unwrap().len(), 1);
    fixture
        .trash
        .purge(Fixture::REPO, first.deleted_ms + 31 * day)
        .unwrap();

    assert_eq!(fixture.trash.list(Fixture::REPO).await.unwrap(), []);
    assert!(
        fixture
            .trash
            .restore(Fixture::REPO, &first.id)
            .await
            .is_err()
    );
    assert_eq!(fixture.read("B.md"), b"b");
}

#[tokio::test]
async fn a_deleted_folder_returns_with_all_its_files() {
    let fixture = Fixture::new();
    fixture.write("Box/A.md", b"a");
    fixture.write("Box/In/.attachments/b.png", b"b");

    let item = fixture
        .trash
        .add(Fixture::REPO, Fixture::path("Box"))
        .await
        .unwrap();
    assert!(!fixture.on_disk("Box").exists());
    assert_eq!(item.size, 2);
    fixture
        .trash
        .restore(Fixture::REPO, &item.id)
        .await
        .unwrap();

    assert_eq!(fixture.read("Box/A.md"), b"a");
    assert_eq!(fixture.read("Box/In/.attachments/b.png"), b"b");
}

#[tokio::test]
async fn an_id_that_is_not_an_item_is_refused() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"a");
    for id in ["..", "../..", "", "00000000-0000-0000-0000-000000000000"] {
        assert!(fixture.trash.restore(Fixture::REPO, id).await.is_err());
    }
    assert!(fixture.trash.list("..").await.is_err());
}

#[cfg(windows)]
#[tokio::test]
async fn a_file_that_another_program_holds_stays_where_it_is() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = Fixture::new();
    fixture.write("A.md", b"a");
    let held = fs::File::options()
        .read(true)
        .share_mode(1)
        .open(fixture.on_disk("A.md"))
        .unwrap();

    let deleted = fixture
        .trash
        .add(Fixture::REPO, Fixture::path("A.md"))
        .await;
    drop(held);

    assert!(deleted.is_err());
    assert_eq!(fixture.read("A.md"), b"a");
    assert_eq!(fixture.trash.list(Fixture::REPO).await.unwrap(), []);
}

#[tokio::test]
async fn a_restore_is_reported_as_an_action() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"a");
    let item = fixture
        .trash
        .add(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();
    let mut events = fixture.events.subscribe();

    fixture
        .trash
        .restore(Fixture::REPO, &item.id)
        .await
        .unwrap();

    let Ok(AppEvent::RepoChanged(changed)) = events.try_recv() else {
        panic!("no event");
    };
    assert_eq!(changed.source, ChangeSource::Action);
    assert_eq!(changed.paths, ["A.md"]);
}

#[tokio::test]
async fn a_clock_that_jumps_ahead_empties_nothing() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"a");
    let item = fixture
        .trash
        .add(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();
    let year = 365 * 24 * 60 * 60 * 1000;

    for _ in 0..3 {
        fixture
            .trash
            .purge(Fixture::REPO, item.deleted_ms + year)
            .unwrap();
    }

    assert_eq!(fixture.trash.list(Fixture::REPO).await.unwrap(), [item]);
}

// One thread runs the test: another task gets a turn only if the work is elsewhere.
#[tokio::test]
async fn the_disk_work_of_the_trash_leaves_the_async_thread_free() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"a");
    let ran = Arc::new(AtomicBool::new(false));
    let flag = ran.clone();
    tokio::spawn(async move { flag.store(true, Ordering::SeqCst) });

    fixture
        .trash
        .add(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();

    assert!(ran.load(Ordering::SeqCst));
}

#[tokio::test]
async fn an_item_without_its_entry_is_not_listed_and_one_left_aside_comes_back() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"a");
    let item = fixture
        .trash
        .add(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();
    let folder = fixture
        .data
        .join("trash")
        .join(Fixture::REPO)
        .join(&item.id);

    SetAside::take(&folder.join("content")).unwrap();
    assert_eq!(
        fixture.trash.list(Fixture::REPO).await.unwrap(),
        std::slice::from_ref(&item)
    );

    fs::remove_file(folder.join("content")).unwrap();
    assert_eq!(fixture.trash.list(Fixture::REPO).await.unwrap(), []);
}
