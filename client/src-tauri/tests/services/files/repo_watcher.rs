use std::collections::BTreeSet;
use std::fs;
use std::time::Duration;

use common::request::AddRepo;
use common::structs::{AppEvent, ChangeSource, RepoChanged};
use tokio::sync::broadcast::Receiver;
use tokio::time::timeout;

use super::fixture::Fixture;

// The changes that arrive until nothing more comes for a while.
struct Changes;

impl Changes {
    async fn collect(events: &mut Receiver<AppEvent>) -> Vec<RepoChanged> {
        let mut found = Vec::new();
        while let Ok(Ok(event)) = timeout(Duration::from_millis(1500), events.recv()).await {
            if let AppEvent::RepoChanged(changed) = event {
                found.push(changed);
            }
        }
        found
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_by_another_program_is_reported() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"one");
    fixture.files.start().await;
    let mut events = fixture.events.subscribe();

    fixture.write("A.md", b"one two");
    fixture.write("New/B.md", b"b");
    let changes = Changes::collect(&mut events).await;
    let paths: BTreeSet<&str> = changes
        .iter()
        .flat_map(|changed| changed.paths.iter().map(String::as_str))
        .collect();
    assert_eq!(paths, BTreeSet::from(["A.md", "New", "New/B.md"]));
    assert!(
        changes
            .iter()
            .all(|changed| changed.source == ChangeSource::Outside)
    );

    fs::remove_file(fixture.on_disk("A.md")).unwrap();
    let changes = Changes::collect(&mut events).await;
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].repo_id, Fixture::REPO);
    assert_eq!(changes[0].paths, ["A.md"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn our_own_save_is_not_an_outside_change() {
    let fixture = Fixture::new();
    fixture.write("Box/A.md", b"one");
    fixture.files.start().await;
    let mut events = fixture.events.subscribe();

    for _ in 0..3 {
        let edit = Fixture::edit(0, 0, "more ");
        fixture.save("Box/A.md", vec![edit]).await.unwrap();
    }

    let changes = Changes::collect(&mut events).await;
    let sources: Vec<ChangeSource> = changes.iter().map(|changed| changed.source).collect();
    assert_eq!(sources, [ChangeSource::Saved; 3]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_made_or_removed_entry_is_reported_once() {
    let fixture = Fixture::new();
    fixture.files.start().await;
    let mut events = fixture.events.subscribe();

    let files = &fixture.files;
    files
        .create(Fixture::REPO, None, "A".to_string())
        .await
        .unwrap();
    let made = Changes::collect(&mut events).await;
    assert_eq!(made.len(), 1);
    assert_eq!(made[0].source, ChangeSource::Action);

    files
        .delete(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();
    assert_eq!(Changes::collect(&mut events).await.len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_thousand_changed_files_give_a_few_events() {
    let fixture = Fixture::new();
    for note in 0..1000 {
        fixture.write(&format!("N{note}.md"), b"one");
    }
    fixture.files.start().await;
    let mut events = fixture.events.subscribe();

    for note in 0..1000 {
        fixture.write(&format!("N{note}.md"), b"two two");
    }
    let changes = Changes::collect(&mut events).await;

    let paths: BTreeSet<&String> = changes.iter().flat_map(|changed| &changed.paths).collect();
    println!("1000 changed files: {} events", changes.len());
    assert_eq!(paths.len(), 1000);
    assert!(changes.len() <= 5, "{} events", changes.len());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_write_that_the_sync_announces_is_reported_once_as_sync() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"one");
    fixture.files.start().await;
    let mut events = fixture.events.subscribe();

    let lock = fixture.repos.write_lock(Fixture::REPO);
    let held = lock.lock().await;
    fixture.write("A.md", b"one two");
    fixture.write("B/C.md", b"c");
    // Longer than the watcher waits, so it must wait for the lock.
    tokio::time::sleep(Duration::from_millis(600)).await;
    let written = vec!["A.md".to_string(), "B/C.md".to_string()];
    fixture.files.announce_sync(Fixture::REPO, written.clone());
    drop(held);

    let changes = Changes::collect(&mut events).await;
    assert_eq!(changes.len(), 1, "{changes:?}");
    assert_eq!(changes[0].source, ChangeSource::Sync);
    assert_eq!(changes[0].paths, written);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_watcher_starts_and_stops_with_the_repo_events() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"one");
    fixture.files.start().await;
    let mut events = fixture.events.subscribe();
    let pause = Duration::from_millis(500);

    fixture.repos.remove(Fixture::REPO).await.unwrap();
    tokio::time::sleep(pause).await;
    fixture.write("A.md", b"one two");
    assert_eq!(Changes::collect(&mut events).await, []);

    git2::Repository::init(&fixture.root).unwrap();
    let root = fixture.root.to_string_lossy().into_owned();
    fixture
        .repos
        .add(AddRepo::Open {
            root,
            sync: false,
            make: false,
        })
        .await
        .unwrap();
    tokio::time::sleep(pause).await;
    fixture.write("A.md", b"one two three");
    let changes = Changes::collect(&mut events).await;
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].paths, ["A.md"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_repo_folder_that_went_and_came_back_is_watched_again() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"one");
    fixture.files.start().await;
    let mut events = fixture.events.subscribe();
    let away = fixture.dir.path().join("away");
    // Longer than the wait between two looks.
    let look = Duration::from_secs(5);

    fs::rename(&fixture.root, &away).unwrap();
    tokio::time::sleep(look).await;
    fs::write(away.join("A.md"), b"one two").unwrap();
    fs::rename(&away, &fixture.root).unwrap();
    tokio::time::sleep(look).await;

    let changes = Changes::collect(&mut events).await;
    assert_eq!(changes.len(), 1, "{changes:?}");
    assert_eq!(changes[0].paths, ["A.md"]);

    fixture.write("A.md", b"one two three");
    assert_eq!(Changes::collect(&mut events).await.len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "known gap"]
async fn a_repo_folder_that_was_made_again_gets_a_new_watcher() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"one");
    fixture.files.start().await;
    let mut events = fixture.events.subscribe();

    fs::remove_dir_all(&fixture.root).unwrap();
    fs::create_dir(&fixture.root).unwrap();
    fixture.write("A.md", b"one two");
    tokio::time::sleep(Duration::from_secs(5)).await;
    Changes::collect(&mut events).await;

    fixture.write("A.md", b"one two three");
    let changes = Changes::collect(&mut events).await;
    assert_eq!(changes.len(), 1, "{changes:?}");
    assert_eq!(changes[0].paths, ["A.md"]);
}
