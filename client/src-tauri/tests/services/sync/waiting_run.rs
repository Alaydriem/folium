use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use common::structs::SyncState;
use common::structs::sync::backend::StopFlag;
use folium_lib::services::files::SetAside;
use folium_lib::services::sync::{RunAnswer, SyncStep};

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;
use super::world::World;

// Nothing listens there. Port 9 is not safe for this: some computers answer it with silence.
const DEAD: &str = "http://127.0.0.1:1/r.git";

static STARTED: AtomicUsize = AtomicUsize::new(0);

struct Background;

// No entry of the folder can get another name until this goes.
#[cfg(unix)]
struct LockedFolder(std::path::PathBuf);

#[cfg(unix)]
impl LockedFolder {
    fn new(folder: &Path) -> Self {
        Self::allow(folder, 0o555);
        Self(folder.to_path_buf())
    }

    fn allow(folder: &Path, mode: u32) {
        use std::os::unix::fs::PermissionsExt;

        fs::set_permissions(folder, fs::Permissions::from_mode(mode)).unwrap();
    }
}

#[cfg(unix)]
impl Drop for LockedFolder {
    fn drop(&mut self) {
        Self::allow(&self.0, 0o755);
    }
}

impl Background {
    // An app that ended with an edit that was not sent, and a new process with no window.
    async fn after_an_edit(world: &World<'_>) -> EngineApp {
        let app = world.app();
        app.started().await;
        app.save(&world.pc.root, "a.md", "changed\n").await;
        drop(app);
        EngineApp::open(&world.data)
    }

    async fn run(app: &EngineApp) -> RunAnswer {
        app.engine.run_waiting(StopFlag::new()).await
    }

    fn count(step: SyncStep) {
        if step == SyncStep::Started {
            STARTED.fetch_add(1, Ordering::SeqCst);
            std::thread::sleep(Duration::from_millis(300));
        }
    }

    // Another program holds the file, so nothing can rename it until the handle goes.
    #[cfg(windows)]
    fn block(aside: &Path) -> fs::File {
        use std::os::windows::fs::OpenOptionsExt;

        let mut options = fs::OpenOptions::new();
        options.read(true).share_mode(0).open(aside).unwrap()
    }

    #[cfg(unix)]
    fn block(aside: &Path) -> LockedFolder {
        LockedFolder::new(aside.parent().unwrap())
    }

    fn remote_files(world: &World<'_>) -> String {
        world.phone.git(&["fetch", "-q"]);
        world
            .phone
            .git(&["ls-tree", "-r", "--name-only", "origin/main"])
    }
}

#[tokio::test]
async fn a_waiting_edit_is_sent_without_a_started_engine() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Background::after_an_edit(&world).await;

    assert_eq!(Background::run(&app).await, RunAnswer::Done);

    world.phone.sync();
    let text = fs::read_to_string(world.phone.root.join("a.md")).unwrap();
    assert_eq!(text, "changed\n");
    assert_eq!(app.unsent(), None);
}

#[tokio::test]
async fn offline_answers_again() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Background::after_an_edit(&world).await;
    world.pc.git(&["remote", "set-url", "origin", DEAD]);

    assert_eq!(Background::run(&app).await, RunAnswer::Again);

    assert!(app.unsent().is_some_and(|mark| !mark.hold));
}

#[tokio::test]
async fn a_stopped_run_answers_again() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Background::after_an_edit(&world).await;
    let stop = StopFlag::new();
    stop.stop();

    assert_eq!(app.engine.run_waiting(stop).await, RunAnswer::Again);
}

#[tokio::test]
async fn a_held_repo_is_left_alone_and_answers_done() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Background::after_an_edit(&world).await;
    let file = world.data.join("sync/test.unsent.json");
    let text = fs::read_to_string(&file).unwrap();
    fs::write(&file, text.replace("\"hold\":false", "\"hold\":true")).unwrap();
    assert!(app.unsent().unwrap().hold);
    let head = world.head();

    assert_eq!(Background::run(&app).await, RunAnswer::Done);

    assert_eq!(world.head(), head);
    assert!(app.unsent().is_some());
}

#[tokio::test]
async fn nothing_unsent_makes_no_commit() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    world.pc.write("a.md", "changed with no word to the app\n");
    let head = world.head();

    assert_eq!(Background::run(&app).await, RunAnswer::Done);

    assert_eq!(world.head(), head);
}

#[tokio::test(flavor = "multi_thread")]
async fn it_waits_for_a_running_sync_and_starts_no_second_one() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Background::after_an_edit(&world).await;
    app.engine.set_step_probe(Background::count);
    let engine = app.engine.clone();
    let first = tokio::spawn(async move { engine.sync_now(EngineApp::REPO).await });
    let begun = Instant::now();
    while app.state().await != SyncState::Running {
        assert!(begun.elapsed() < Duration::from_secs(5), "no sync started");
        tokio::time::sleep(Duration::from_millis(5)).await;
    }

    assert_eq!(Background::run(&app).await, RunAnswer::Done);

    assert_eq!(STARTED.load(Ordering::SeqCst), 1);
    EngineApp::idle(&app.state().await);
    first.await.unwrap().unwrap();
    assert_eq!(app.unsent(), None);
}

// Without the repair, the note would look deleted and the deletion would be sent.
#[tokio::test]
async fn a_file_with_a_temporary_name_gets_its_name_back_first() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n"), ("Box/b.md", b"b\n")]);
    let app = Background::after_an_edit(&world).await;
    let note = world.pc.root.join("Box/b.md");
    SetAside::take(&note).unwrap();
    assert!(!note.exists());

    assert_eq!(Background::run(&app).await, RunAnswer::Done);

    assert_eq!(fs::read_to_string(&note).unwrap(), "b\n");
    assert_eq!(Background::remote_files(&world), "Box/b.md\na.md\n");
}

// Another program holds the file, so the repair cannot give the name back.
#[tokio::test]
async fn a_repair_that_fails_sends_nothing() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n"), ("Box/b.md", b"b\n")]);
    let app = Background::after_an_edit(&world).await;
    let note = world.pc.root.join("Box/b.md");
    let aside = SetAside::take(&note).unwrap();
    let head = world.head();
    let blocked = Background::block(aside.path());

    assert_eq!(Background::run(&app).await, RunAnswer::Again);

    assert_eq!(world.head(), head);
    assert_eq!(Background::remote_files(&world), "Box/b.md\na.md\n");
    assert!(matches!(app.state().await, SyncState::Failed { .. }));
    assert_eq!(app.unsent().unwrap().tries, 1);

    drop(blocked);
    assert_eq!(Background::run(&app).await, RunAnswer::Done);
    assert_eq!(fs::read_to_string(&note).unwrap(), "b\n");
    assert_eq!(Background::remote_files(&world), "Box/b.md\na.md\n");
}

#[tokio::test]
async fn a_repo_with_a_rename_journal_is_left_alone() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Background::after_an_edit(&world).await;
    let head = world.head();
    let folder = world.data.join("rename_journal");
    fs::create_dir_all(&folder).unwrap();
    // One that cannot be read is still a rename that did not end.
    fs::write(folder.join("test.json"), "not a journal").unwrap();

    assert_eq!(Background::run(&app).await, RunAnswer::Done);

    assert_eq!(world.head(), head);
    assert!(app.unsent().is_some_and(|mark| !mark.hold));
    fs::remove_file(folder.join("test.json")).unwrap();
    assert_eq!(Background::run(&app).await, RunAnswer::Done);
    assert_eq!(app.unsent(), None);
}
