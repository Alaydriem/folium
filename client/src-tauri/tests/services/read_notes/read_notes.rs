use std::fs;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use common::request::MergeRequest;
use common::structs::sync::backend::{OutsideChange, StopFlag};
use common::structs::{AppEvent, ChangeSource, LineEnd, Repo, RepoChanged, RepoSettings};
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::host::SyncHostType;
use folium_lib::services::artifacts::ArtifactStorage;
use folium_lib::services::links::LinkService;
use folium_lib::services::read_notes::ReadNotes;
use tokio::sync::broadcast::Receiver;

use crate::services::files::fixture::Fixture;

// A made-up garden notebook, with the events that its services publish.
struct Garden {
    fixture: Fixture,
    notes: Arc<ReadNotes>,
    events: Receiver<AppEvent>,
}

impl Garden {
    const BEDS: &'static str = "Beds.md";
    const OLD: &'static str = "Beans by the wall.\n";
    const NEW: &'static str = "Beans by the wall. Peas by the gate.\n";

    fn new() -> Self {
        let fixture = Fixture::new();
        fixture.write(Self::BEDS, Self::OLD.as_bytes());
        let events = fixture.events.subscribe();
        let notes = Self::service(&fixture);
        Self {
            fixture,
            notes,
            events,
        }
    }

    fn service(fixture: &Fixture) -> Arc<ReadNotes> {
        ReadNotes::new_shared(
            fixture.repos.clone(),
            fixture.events.clone(),
            fixture.data.clone(),
            fixture.shutdown.clone(),
        )
    }

    // Gives the service all that was published since the last time.
    async fn hear(&mut self) {
        while let Ok(event) = self.events.try_recv() {
            self.notes.heard(&event).await;
        }
    }

    async fn changed(&self, paths: &[&str], source: ChangeSource) {
        let event = AppEvent::RepoChanged(RepoChanged {
            repo_id: Fixture::REPO.to_string(),
            paths: paths.iter().map(|path| path.to_string()).collect(),
            source,
        });
        self.notes.heard(&event).await;
    }

    async fn outside(&self, path: &str, text: &str) {
        self.fixture.write(path, text.as_bytes());
        self.changed(&[path], ChangeSource::Outside).await;
    }

    async fn type_in(&mut self, path: &str, text: &str) {
        let old = self.fixture.text(path).await;
        let end = old.encode_utf16().count() as u32;
        let edit = Fixture::edit(0, end, text);
        self.fixture.save(path, vec![edit]).await.unwrap();
        self.hear().await;
    }

    async fn marked(&self, path: &str) -> bool {
        let found = self.notes.opened(Fixture::REPO, Fixture::path(path)).await;
        found.unwrap().is_some()
    }

    async fn copy(&self, path: &str) -> Option<String> {
        let found = self.notes.text(Fixture::REPO, Fixture::path(path)).await;
        found
            .unwrap()
            .map(|bytes| String::from_utf8(bytes).unwrap())
    }

    async fn waiting(&self) -> Vec<String> {
        self.notes.uncommitted(Fixture::REPO).await
    }

    // What a sync brings for the note, with the text from before the other program.
    fn arrival(at_ms: u64, before: Option<&str>) -> OutsideChange {
        OutsideChange {
            path: Fixture::path(Self::BEDS),
            at_ms,
            before: None,
            before_text: before.map(|text| text.as_bytes().to_vec()),
        }
    }

    fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64
    }
}

#[tokio::test]
async fn another_program_marks_a_read_note() {
    let garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);

    let before = Garden::now_ms();
    garden.outside(Garden::BEDS, Garden::NEW).await;

    let found = garden
        .notes
        .opened(Fixture::REPO, Fixture::path(Garden::BEDS))
        .await
        .unwrap()
        .unwrap();
    assert!(found.at_ms.abs_diff(before) < 60_000);
    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::OLD)
    );
}

#[tokio::test]
async fn a_note_never_opened_has_no_mark() {
    let garden = Garden::new();
    garden.notes.start().await;

    garden.outside(Garden::BEDS, Garden::NEW).await;

    assert_eq!(garden.copy(Garden::BEDS).await, None);
    assert!(!garden.marked(Garden::BEDS).await);
    assert_eq!(garden.waiting().await, [Garden::BEDS]);
}

#[tokio::test]
async fn typing_makes_no_mark() {
    let mut garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);

    garden.type_in(Garden::BEDS, Garden::NEW).await;

    assert!(!garden.marked(Garden::BEDS).await);
    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::NEW)
    );
    assert!(garden.waiting().await.is_empty());
}

#[tokio::test]
async fn an_action_makes_no_mark() {
    let garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);

    garden.fixture.write(Garden::BEDS, Garden::NEW.as_bytes());
    garden.changed(&[Garden::BEDS], ChangeSource::Action).await;

    assert!(!garden.marked(Garden::BEDS).await);
    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::NEW)
    );
}

#[tokio::test]
async fn leaving_ends_the_mark() {
    let garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);
    garden.outside(Garden::BEDS, Garden::NEW).await;
    assert!(garden.marked(Garden::BEDS).await);

    garden
        .notes
        .left(Fixture::REPO, Fixture::path(Garden::BEDS))
        .await;

    assert!(!garden.marked(Garden::BEDS).await);
    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::NEW)
    );
    // The commit still has to say that another program made the change.
    assert_eq!(garden.waiting().await, [Garden::BEDS]);
}

#[tokio::test]
async fn the_same_text_again_makes_no_mark() {
    let garden = Garden::new();
    garden.notes.start().await;
    assert!(!garden.marked(Garden::BEDS).await);

    std::thread::sleep(Duration::from_millis(50));
    garden.outside(Garden::BEDS, Garden::OLD).await;
    assert!(!garden.marked(Garden::BEDS).await);
    assert!(garden.waiting().await.is_empty());

    garden.outside(Garden::BEDS, Garden::NEW).await;
    garden.outside(Garden::BEDS, Garden::OLD).await;
    assert!(!garden.marked(Garden::BEDS).await);
}

#[tokio::test]
async fn typing_before_the_change_is_not_in_it() {
    let mut garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);
    let typed = "Beans by the fence.\n";

    garden.type_in(Garden::BEDS, typed).await;
    garden.outside(Garden::BEDS, Garden::NEW).await;
    garden.type_in(Garden::BEDS, "Leeks.\n").await;

    assert!(garden.marked(Garden::BEDS).await);
    assert_eq!(garden.copy(Garden::BEDS).await.as_deref(), Some(typed));
}

#[tokio::test]
async fn a_change_while_closed_is_found_at_the_start() {
    let mut garden = Garden::new();
    garden.notes.start().await;
    assert!(!garden.marked(Garden::BEDS).await);

    garden.fixture.write(Garden::BEDS, Garden::NEW.as_bytes());
    garden.fixture.write("Seeds.md", b"Kale\n");
    garden.notes = Garden::service(&garden.fixture);
    garden.notes.start().await;

    assert!(garden.marked(Garden::BEDS).await);
    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::OLD)
    );
    assert_eq!(garden.waiting().await, [Garden::BEDS, "Seeds.md"]);
}

#[tokio::test]
async fn what_folium_wrote_is_no_change_at_the_next_start() {
    let mut garden = Garden::new();
    garden.notes.start().await;
    assert!(!garden.marked(Garden::BEDS).await);

    garden.type_in(Garden::BEDS, Garden::NEW).await;
    garden.notes = Garden::service(&garden.fixture);
    garden.notes.start().await;

    assert!(!garden.marked(Garden::BEDS).await);
    assert!(garden.waiting().await.is_empty());
}

#[tokio::test]
async fn the_first_start_marks_nothing() {
    let garden = Garden::new();

    garden.notes.start().await;

    assert!(garden.waiting().await.is_empty());
    assert!(!garden.marked(Garden::BEDS).await);
}

#[tokio::test]
async fn a_move_takes_the_copy_along() {
    let mut garden = Garden::new();
    garden.fixture.write("Box/Herbs.md", Garden::OLD.as_bytes());
    for path in [Garden::BEDS, "Box/Herbs.md"] {
        assert!(!garden.marked(path).await);
        garden.outside(path, Garden::NEW).await;
    }
    let files = garden.fixture.files.clone();

    // The event of the rename can be heard before the move is told, or after.
    let (from, to) = (Fixture::path(Garden::BEDS), Fixture::path("Plan.md"));
    files
        .rename(Fixture::REPO, from.clone(), to.clone())
        .await
        .unwrap();
    garden.hear().await;
    garden.notes.moved(Fixture::REPO, &from, &to).await;

    let (from, to) = (Fixture::path("Box"), Fixture::path("Crate"));
    files
        .rename(Fixture::REPO, from.clone(), to.clone())
        .await
        .unwrap();
    garden.notes.moved(Fixture::REPO, &from, &to).await;
    garden.hear().await;

    for path in ["Plan.md", "Crate/Herbs.md"] {
        assert!(garden.marked(path).await, "{path}");
        assert_eq!(garden.copy(path).await.as_deref(), Some(Garden::OLD));
    }
    assert_eq!(garden.copy(Garden::BEDS).await, None);
    assert_eq!(garden.copy("Box/Herbs.md").await, None);
    assert_eq!(garden.waiting().await, ["Crate/Herbs.md", "Plan.md"]);
}

#[tokio::test]
async fn a_rename_in_folium_takes_the_copy_along() {
    let garden = Garden::new();
    let base = &garden.fixture;
    let storage = ArtifactStorage::new_shared(
        base.dir.path().join("artifact_storage"),
        ArtifactStorage::DELAY,
    );
    let links = LinkService::new_shared(
        base.repos.clone(),
        base.files.clone(),
        base.events.clone(),
        base.shutdown.clone(),
        storage,
        base.data.clone(),
        garden.notes.clone(),
    );
    assert!(!garden.marked(Garden::BEDS).await);

    links
        .rename(
            Fixture::REPO,
            Fixture::path(Garden::BEDS),
            Fixture::path("Plan.md"),
            Vec::new(),
        )
        .await
        .unwrap();

    assert_eq!(garden.copy("Plan.md").await.as_deref(), Some(Garden::OLD));
}

#[tokio::test]
async fn a_deleted_note_leaves_no_copy() {
    let mut garden = Garden::new();
    garden.fixture.write("Box/Herbs.md", Garden::OLD.as_bytes());
    assert!(!garden.marked(Garden::BEDS).await);
    assert!(!garden.marked("Box/Herbs.md").await);

    for path in [Garden::BEDS, "Box"] {
        let path = Fixture::path(path);
        garden
            .fixture
            .files
            .delete(Fixture::REPO, path)
            .await
            .unwrap();
    }
    garden.hear().await;

    assert_eq!(garden.copy(Garden::BEDS).await, None);
    assert_eq!(garden.copy("Box/Herbs.md").await, None);
}

#[tokio::test]
async fn a_removed_notebook_leaves_no_copy() {
    let mut garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);

    garden.fixture.repos.remove(Fixture::REPO).await.unwrap();
    garden.hear().await;

    assert_eq!(garden.copy(Garden::BEDS).await, None);
}

#[tokio::test]
async fn a_note_over_1_mb_gets_no_copy() {
    let garden = Garden::new();
    let long = "a".repeat(1024 * 1024 + 1);
    garden.fixture.write("Long.md", long.as_bytes());

    assert!(!garden.marked("Long.md").await);
    assert_eq!(garden.copy("Long.md").await, None);

    // A read note that grows past the limit loses its copy and its mark.
    assert!(!garden.marked(Garden::BEDS).await);
    garden.outside(Garden::BEDS, &long).await;
    assert!(!garden.marked(Garden::BEDS).await);
    assert_eq!(garden.copy(Garden::BEDS).await, None);
}

#[tokio::test]
async fn a_damaged_store_is_made_again() {
    let garden = Garden::new();
    fs::write(
        garden.fixture.data.join("read_notes.sqlite"),
        "not a database ".repeat(100),
    )
    .unwrap();

    assert!(!garden.marked(Garden::BEDS).await);

    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::OLD)
    );
}

#[tokio::test]
async fn a_change_that_arrived_marks_a_read_note() {
    let garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);
    garden.fixture.write(Garden::BEDS, Garden::NEW.as_bytes());

    // As a sync does it: first what arrived, then its event.
    let arrived = [Garden::arrival(5_000, None)];
    garden.notes.arrived(Fixture::REPO, &arrived).await;
    garden.changed(&[Garden::BEDS], ChangeSource::Sync).await;

    let found = garden
        .notes
        .opened(Fixture::REPO, Fixture::path(Garden::BEDS))
        .await
        .unwrap();
    assert_eq!(found.map(|change| change.at_ms), Some(5_000));
    // It came from another device, so a commit of this one does not name it.
    assert!(garden.waiting().await.is_empty());
}

#[tokio::test]
async fn a_commit_takes_the_names_of_changed_files() {
    let garden = Garden::new();
    garden.notes.start().await;
    garden.outside(Garden::BEDS, Garden::NEW).await;
    garden.outside("Plan.html", "<p>Plan</p>").await;
    assert_eq!(garden.waiting().await, [Garden::BEDS, "Plan.html"]);

    let named = ["Plan.html".to_string()];
    garden.notes.committed(Fixture::REPO, &named).await;

    assert_eq!(garden.waiting().await, [Garden::BEDS]);
}

#[tokio::test]
async fn the_core_follows_changes_with_no_window() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("repo");
    fs::create_dir_all(&root).unwrap();
    fs::write(root.join("Beds.md"), Garden::OLD).unwrap();
    let repos = vec![Repo {
        id: Fixture::REPO.to_string(),
        name: "Garden".to_string(),
        root: root.to_string_lossy().into_owned(),
        missing: false,
        settings: RepoSettings::default(),
    }];
    fs::write(
        dir.path().join("repos.json"),
        serde_json::to_vec(&repos).unwrap(),
    )
    .unwrap();
    let core = SyncCore::new(
        AppPaths::new(dir.path().to_path_buf(), dir.path().join("cache")),
        Arc::new(TokenStore::memory()),
        Arc::new(SyncHostType::None),
    );
    let note = || Fixture::path("Beds.md");
    core.read_notes.opened(Fixture::REPO, note()).await.unwrap();

    fs::write(root.join("Beds.md"), Garden::NEW).unwrap();
    core.events.publish(AppEvent::RepoChanged(RepoChanged {
        repo_id: Fixture::REPO.to_string(),
        paths: vec!["Beds.md".to_string()],
        source: ChangeSource::Sync,
    }));

    // The run of a process with no window ends only when the change was heard.
    core.run_waiting(StopFlag::default()).await;

    let copy = core.read_notes.text(Fixture::REPO, note()).await.unwrap();
    assert_eq!(copy.as_deref(), Some(Garden::NEW.as_bytes()));
    core.shutdown.cancel();
}

impl Garden {
    // The notes that were told as marked since `events` was made or last asked.
    fn marks(events: &mut Receiver<AppEvent>) -> Vec<String> {
        let mut paths = Vec::new();
        while let Ok(event) = events.try_recv() {
            if let AppEvent::NoteMarked(marked) = event {
                assert_eq!(marked.repo_id, Fixture::REPO);
                paths.extend(marked.paths);
            }
        }
        paths
    }

    // The merge that follows a save which found another text on disk.
    async fn merge(&self, base: &str, mine: &str) {
        let request = MergeRequest {
            path: Fixture::path(Self::BEDS),
            base_text: base.to_string(),
            my_text: mine.to_string(),
            line_end: LineEnd::Lf,
            bom: false,
        };
        self.fixture
            .files
            .merge(Fixture::REPO, request)
            .await
            .unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_that_a_merge_takes_in_is_marked() {
    let mut garden = Garden::new();
    garden.fixture.files.start().await;
    assert!(!garden.marked(Garden::BEDS).await);

    // The merge runs before the watcher looks.
    let outside = "Kale.\nBeans by the wall.\n";
    garden.fixture.write(Garden::BEDS, outside.as_bytes());
    let typed = "Beans by the wall.\nPeas.\n";
    garden.merge(Garden::OLD, typed).await;
    garden.hear().await;

    // Both are in the note, so the merge had no conflict.
    let merged = garden.fixture.text(Garden::BEDS).await;
    assert_eq!(merged, "Kale.\nBeans by the wall.\nPeas.\n");
    assert!(garden.marked(Garden::BEDS).await);
    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::OLD)
    );
    assert_eq!(garden.waiting().await, [Garden::BEDS]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_merge_after_a_write_of_folium_makes_no_mark() {
    let mut garden = Garden::new();
    garden.fixture.files.start().await;
    assert!(!garden.marked(Garden::BEDS).await);

    garden
        .type_in(Garden::BEDS, "Leeks.\nBeans by the wall.\n")
        .await;
    let typed = "Beans by the wall.\nPeas.\n";
    garden.merge(Garden::OLD, typed).await;
    garden.hear().await;

    assert!(!garden.marked(Garden::BEDS).await);
    assert!(garden.waiting().await.is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_save_just_before_the_stop_is_no_change_at_the_next_start() {
    let mut garden = Garden::new();
    garden.notes.start().await;
    assert!(!garden.marked(Garden::BEDS).await);
    garden.notes.listen();

    let end = Garden::OLD.encode_utf16().count() as u32;
    let edit = Fixture::edit(0, end, Garden::NEW);
    garden.fixture.save(Garden::BEDS, vec![edit]).await.unwrap();
    garden.fixture.shutdown.cancel();
    garden.notes.stop().await;

    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::NEW)
    );
    garden.notes = Garden::service(&garden.fixture);
    garden.notes.start().await;
    assert!(!garden.marked(Garden::BEDS).await);
    assert!(garden.waiting().await.is_empty());
}

#[tokio::test]
async fn a_new_mark_is_told_once() {
    let garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);
    let mut events = garden.fixture.events.subscribe();

    garden.outside(Garden::BEDS, Garden::NEW).await;
    garden.outside(Garden::BEDS, "Beans.\n").await;

    assert_eq!(Garden::marks(&mut events), [Garden::BEDS]);
}

#[tokio::test]
async fn a_note_never_read_tells_no_mark() {
    let garden = Garden::new();
    garden.notes.start().await;
    let mut events = garden.fixture.events.subscribe();

    garden.outside(Garden::BEDS, Garden::NEW).await;

    assert!(Garden::marks(&mut events).is_empty());
}

#[tokio::test]
async fn a_mark_from_the_start_or_from_a_sync_is_told() {
    let garden = Garden::new();
    garden.notes.start().await;
    assert!(!garden.marked(Garden::BEDS).await);
    let mut events = garden.fixture.events.subscribe();

    garden.fixture.write(Garden::BEDS, Garden::NEW.as_bytes());
    garden.notes.start().await;
    assert_eq!(Garden::marks(&mut events), [Garden::BEDS]);

    garden
        .notes
        .left(Fixture::REPO, Fixture::path(Garden::BEDS))
        .await;
    garden.fixture.write(Garden::BEDS, b"Beans.\n");
    let arrived = [Garden::arrival(5_000, None)];
    garden.notes.arrived(Fixture::REPO, &arrived).await;
    assert_eq!(Garden::marks(&mut events), [Garden::BEDS]);
}

#[tokio::test]
async fn many_new_marks_are_told_in_one_event() {
    let garden = Garden::new();
    garden.fixture.write("Plan.md", Garden::OLD.as_bytes());
    assert!(!garden.marked(Garden::BEDS).await);
    assert!(!garden.marked("Plan.md").await);
    let mut events = garden.fixture.events.subscribe();

    garden.fixture.write(Garden::BEDS, Garden::NEW.as_bytes());
    garden.fixture.write("Plan.md", Garden::NEW.as_bytes());
    garden
        .changed(&[Garden::BEDS, "Plan.md"], ChangeSource::Outside)
        .await;

    let mut told = Vec::new();
    while let Ok(event) = events.try_recv() {
        if let AppEvent::NoteMarked(marked) = event {
            told.push(marked.paths);
        }
    }
    assert_eq!(
        told,
        [vec![Garden::BEDS.to_string(), "Plan.md".to_string()]]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_conflict_that_keeps_the_typed_text_is_no_change_of_another_program() {
    let mut garden = Garden::new();
    garden.fixture.files.start().await;
    assert!(!garden.marked(Garden::BEDS).await);

    // Both changed the same line, before the watcher looks.
    garden.fixture.write(Garden::BEDS, b"Beans by the fence.\n");
    let typed = "Beans by the house.\n";
    garden.merge(Garden::OLD, typed).await;
    garden.hear().await;

    assert_eq!(garden.fixture.text(Garden::BEDS).await, typed);
    assert!(!garden.marked(Garden::BEDS).await);
    assert!(garden.waiting().await.is_empty());
}

#[tokio::test]
async fn a_change_that_leaves_the_text_from_before_makes_no_mark() {
    let garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);
    garden.fixture.write(Garden::BEDS, Garden::NEW.as_bytes());

    let arrived = [Garden::arrival(5_000, Some(Garden::NEW))];
    garden.notes.arrived(Fixture::REPO, &arrived).await;

    assert!(!garden.marked(Garden::BEDS).await);
    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::NEW)
    );
}

#[tokio::test]
async fn a_note_with_a_mark_keeps_its_copy_when_more_arrives() {
    let garden = Garden::new();
    assert!(!garden.marked(Garden::BEDS).await);
    garden.outside(Garden::BEDS, Garden::NEW).await;
    garden.fixture.write(Garden::BEDS, b"Beans.\n");

    let arrived = [Garden::arrival(5_000, Some(Garden::NEW))];
    garden.notes.arrived(Fixture::REPO, &arrived).await;

    assert!(garden.marked(Garden::BEDS).await);
    assert_eq!(
        garden.copy(Garden::BEDS).await.as_deref(),
        Some(Garden::OLD)
    );
}
