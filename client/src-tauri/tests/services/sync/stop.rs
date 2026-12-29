use std::fs;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use common::request::AddRepo;
use common::structs::SyncState;
use common::structs::sync::backend::StopFlag;
use folium_lib::services::sync::SyncStep;

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;
use super::kill::Kill;
use super::refusing::Refusing;
use super::world::World;

// The step at which the probe stops the run.
static STOP_AT: Mutex<Option<(SyncStep, StopFlag)>> = Mutex::new(None);

struct Stopper;

impl Stopper {
    fn stop_here(step: SyncStep) {
        if let Some((wanted, stop)) = &*STOP_AT.lock().unwrap()
            && *wanted == step
        {
            stop.stop();
        }
    }

    fn after(wait: Duration) -> StopFlag {
        let stop = StopFlag::new();
        let theirs = stop.clone();
        std::thread::spawn(move || {
            std::thread::sleep(wait);
            theirs.stop();
        });
        stop
    }

    fn silent_remote(world: &World<'_>) {
        let url = format!("http://127.0.0.1:{}/r.git", Refusing::silent());
        world.pc.git(&["remote", "set-url", "origin", &url]);
    }
}

#[tokio::test]
async fn a_stopped_run_ends_soon_and_the_next_one_works() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    Stopper::silent_remote(&world);
    world.pc.write("a.md", "changed\n");
    let stop = Stopper::after(Duration::from_millis(200));
    let started = Instant::now();

    app.engine.sync_with(EngineApp::REPO, &stop).await.unwrap();

    assert!(
        started.elapsed() < Duration::from_secs(1),
        "{:?}",
        started.elapsed()
    );
    let mark = app.unsent().expect("a mark");
    assert_eq!((mark.files, mark.hold, mark.tries), (1, false, 0));

    let url = sandbox.remote_url();
    world.pc.git(&["remote", "set-url", "origin", &url]);
    EngineApp::idle(&app.sync().await);
    assert_eq!(app.unsent(), None);
    assert!(world.remote_tip().starts_with(&world.head()));
}

#[tokio::test]
async fn a_run_that_waits_for_another_one_can_stop_too() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    Stopper::silent_remote(&world);
    let long = StopFlag::new();
    let (engine, theirs) = (app.engine.clone(), long.clone());
    let first = tokio::spawn(async move { engine.sync_with(EngineApp::REPO, &theirs).await });
    while !matches!(app.state().await, SyncState::Running) {
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    let started = Instant::now();

    let stop = Stopper::after(Duration::from_millis(200));
    app.engine.sync_with(EngineApp::REPO, &stop).await.unwrap();

    assert!(started.elapsed() < Duration::from_secs(1));
    assert_eq!(app.state().await, SyncState::Running);
    long.stop();
    first.await.unwrap().unwrap();
}

#[tokio::test]
async fn a_stop_at_each_step_loses_nothing() {
    for step in Kill::STEPS {
        let sandbox = Sandbox::new(false);
        let mut world = World::new(&sandbox, &[("a.md", b"a\n"), ("b.md", b"b\n")]);
        let app = world.app();
        world.pc.write("a.md", "a from the pc\n");
        world.pc.write("pc.md", "only on the pc\n");
        world.phone.write("b.md", "b from the phone\n");
        world.phone.sync();
        let (tip, head) = (world.remote_tip(), world.head());
        let stop = StopFlag::new();
        *STOP_AT.lock().unwrap() = Some((step, stop.clone()));
        app.engine.set_step_probe(Stopper::stop_here);

        app.engine.sync_with(EngineApp::REPO, &stop).await.unwrap();

        assert!(stop.is_stopped(), "{step:?}");
        if step != SyncStep::Pushed {
            assert_eq!(world.remote_tip(), tip, "{step:?}");
            assert!(app.unsent().is_some_and(|mark| !mark.hold), "{step:?}");
        }
        // No commit begins after a stop.
        if matches!(step, SyncStep::Started | SyncStep::Scanned) {
            assert_eq!(world.head(), head, "{step:?}");
        } else {
            assert_eq!(world.pc.status(), "", "{step:?}");
        }
        // And no merge.
        let merged = matches!(step, SyncStep::Merged | SyncStep::Pushed);
        let expected = ["b\n", "b from the phone\n"][usize::from(merged)];
        let text = fs::read_to_string(world.pc.root.join("b.md")).unwrap();
        assert_eq!(text, expected, "{step:?}");
        drop(app);

        let app = EngineApp::open(&world.data);
        EngineApp::idle(&app.sync().await);
        world.phone.sync();
        let pc = EngineApp::texts(&world.pc.root);
        assert_eq!(pc, EngineApp::texts(&world.phone.root), "{step:?}");
        let texts: Vec<&str> = pc.iter().map(|(_, text)| text.as_str()).collect();
        assert_eq!(
            texts,
            ["a from the pc\n", "b from the phone\n", "only on the pc\n"],
            "{step:?}"
        );
        assert_eq!(world.pc.status(), "", "{step:?}");
        assert_eq!(app.unsent(), None, "{step:?}");
    }
}

#[tokio::test]
async fn a_stop_does_not_touch_the_sync_of_another_repo() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    Stopper::silent_remote(&world);
    world.pc.write("a.md", "changed\n");
    let root = world.phone.root.to_string_lossy().into_owned();
    let other = app
        .repos
        .add(AddRepo::Open {
            root,
            sync: false,
            make: false,
        })
        .await
        .unwrap();
    let mut settings = other.settings.clone();
    settings.sync_on = true;
    settings.sync_branch = Some("main".to_string());
    app.repos
        .update(&other.id, other.name, settings)
        .await
        .unwrap();
    fs::write(world.phone.root.join("other.md"), "other\n").unwrap();
    let (stop, never) = (StopFlag::new(), StopFlag::new());
    let (engine, theirs) = (app.engine.clone(), stop.clone());
    let first = tokio::spawn(async move { engine.sync_with(EngineApp::REPO, &theirs).await });
    let started = Instant::now();
    while app.state().await != SyncState::Running {
        assert!(started.elapsed() < Duration::from_secs(10), "no first sync");
        tokio::time::sleep(Duration::from_millis(5)).await;
    }

    let (went_on, ()) = tokio::join!(app.engine.sync_with(&other.id, &never), async {
        tokio::time::sleep(Duration::from_millis(50)).await;
        stop.stop();
    });

    EngineApp::idle(&went_on.unwrap());
    first.await.unwrap().unwrap();
    assert!(app.unsent().is_some());
    let sent = world.phone.git(&["ls-remote", "origin", "refs/heads/main"]);
    let head = world.phone.git(&["rev-parse", "HEAD"]);
    assert!(sent.starts_with(head.trim()));
}
