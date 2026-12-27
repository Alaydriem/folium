use std::fs;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use folium_lib::events::EventBus;
use folium_lib::services::sync::SyncStep;

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;
use super::world::World;

// Below the 30 seconds that a page waits after the last save, with room for a slow computer.
const SOON: Duration = Duration::from_secs(25);

static STARTED: AtomicUsize = AtomicUsize::new(0);
static STARTED_AT: Mutex<Option<Instant>> = Mutex::new(None);
static SAVED: AtomicBool = AtomicBool::new(false);
static DURING: OnceLock<(std::path::PathBuf, EventBus)> = OnceLock::new();

struct Phone;

impl Phone {
    // On the screen, with all sent.
    async fn open(world: &World<'_>) -> EngineApp {
        let app = world.app();
        app.started().await;
        app.engine.set_step_probe(Self::count);
        app
    }

    fn count(step: SyncStep) {
        if step == SyncStep::Started {
            STARTED.fetch_add(1, Ordering::SeqCst);
            STARTED_AT.lock().unwrap().get_or_insert_with(Instant::now);
        }
        if step == SyncStep::Fetched
            && let Some((root, events)) = DURING.get()
            && !SAVED.swap(true, Ordering::SeqCst)
        {
            fs::write(root.join("late.md"), "late\n").unwrap();
            EngineApp::tell_saved(events, "late.md");
        }
    }

    // Until the time that Folium asked for is given back, and nothing waits.
    async fn done(app: &EngineApp) -> Vec<String> {
        let started = Instant::now();
        loop {
            let calls = app.time_calls();
            let open = calls.iter().filter(|call| *call == "begin_time").count();
            let ended = calls.iter().filter(|call| *call == "end_time").count();
            if open > 0 && open == ended && app.unsent().is_none() {
                return calls;
            }
            assert!(started.elapsed() < SOON, "{calls:?} {:?}", app.unsent());
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    fn holds(world: &World<'_>, path: &str) -> bool {
        world.phone.git(&["fetch", "-q"]);
        world
            .phone
            .git(&["ls-tree", "-r", "--name-only", "origin/main"])
            .lines()
            .any(|line| line == path)
    }
}

#[tokio::test]
async fn leaving_syncs_at_once() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Phone::open(&world).await;
    app.save(&world.pc.root, "new.md", "new\n").await;
    assert!(!app.engine.is_away());

    app.engine.leave();

    assert!(app.engine.is_away());
    assert_eq!(app.time_calls(), ["queue_retry", "begin_time"]);
    assert_eq!(
        Phone::done(&app).await,
        ["queue_retry", "begin_time", "end_time"]
    );
    assert!(Phone::holds(&world, "new.md"));
}

// The page and the system tell of the leave in no fixed order.
#[tokio::test]
async fn a_late_save_goes_along() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Phone::open(&world).await;

    app.engine.leave();
    assert!(app.time_calls().is_empty());
    tokio::time::sleep(Duration::from_millis(300)).await;
    app.save(&world.pc.root, "new.md", "new\n").await;

    let calls = Phone::done(&app).await;
    assert_eq!(calls, ["queue_retry", "begin_time", "end_time"]);
    assert!(Phone::holds(&world, "new.md"));
}

#[tokio::test]
async fn a_save_during_the_leave_sync_starts_one_more() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Phone::open(&world).await;
    app.save(&world.pc.root, "new.md", "new\n").await;
    DURING
        .set((world.pc.root.clone(), app.events.clone()))
        .ok()
        .unwrap();

    app.engine.leave();
    let started = Instant::now();
    while !Phone::holds(&world, "late.md") {
        assert!(started.elapsed() < SOON, "late.md never arrived");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    Phone::done(&app).await;
    assert!(Phone::holds(&world, "new.md"));
    assert_eq!(STARTED.load(Ordering::SeqCst), 2);
}

#[tokio::test]
async fn steady_saves_do_not_hold_it_back() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Phone::open(&world).await;
    app.save(&world.pc.root, "a.md", "0\n").await;
    let left = Instant::now();

    app.engine.leave();
    let mut count = 0;
    while STARTED.load(Ordering::SeqCst) == 0 && left.elapsed() < SOON {
        count += 1;
        fs::write(world.pc.root.join("a.md"), format!("{count}\n")).unwrap();
        EngineApp::tell_saved(&app.events, "a.md");
        tokio::time::sleep(Duration::from_millis(200)).await;
    }

    let waited = STARTED_AT.lock().unwrap().expect("a sync") - left;
    assert!(waited > Duration::from_millis(1000), "{waited:?}");
    assert!(waited < Duration::from_millis(2500), "{waited:?}");
}

#[tokio::test]
async fn nothing_unsent_asks_for_nothing() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Phone::open(&world).await;

    app.engine.leave();
    tokio::time::sleep(Duration::from_secs(1)).await;

    assert!(app.time_calls().is_empty());
    assert_eq!(STARTED.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn leaving_twice_and_coming_back_runs_one_at_a_time() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Phone::open(&world).await;
    app.save(&world.pc.root, "new.md", "new\n").await;

    for _ in 0..2 {
        app.engine.leave();
        tokio::time::sleep(Duration::from_millis(400)).await;
        app.engine.came_back();
        tokio::time::sleep(Duration::from_millis(400)).await;
    }

    let calls = Phone::done(&app).await;
    assert!(!app.engine.is_away());
    assert!(!calls.iter().any(|call| call.starts_with("show")));
    let time: Vec<&String> = calls.iter().filter(|c| c.ends_with("_time")).collect();
    for pair in time.chunks(2) {
        assert_eq!(pair, ["begin_time", "end_time"], "{calls:?}");
    }
    assert!(Phone::holds(&world, "new.md"));
}

#[tokio::test]
async fn the_time_is_given_back_when_the_system_takes_it_away() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Phone::open(&world).await;
    app.save(&world.pc.root, "new.md", "new\n").await;
    app.engine.leave();

    app.expire();

    let started = Instant::now();
    while app.time_calls().last().unwrap() != "end_time" {
        assert!(started.elapsed() < Duration::from_secs(1));
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(app.unsent().is_some_and(|mark| !mark.hold));
}

#[tokio::test]
async fn a_leave_after_the_system_took_the_time_gets_time_of_its_own() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Phone::open(&world).await;
    app.save(&world.pc.root, "new.md", "new\n").await;
    app.engine.leave();
    app.expire();
    app.engine.came_back();

    app.engine.leave();

    let calls = Phone::done(&app).await;
    let time: Vec<&String> = calls.iter().filter(|c| c.ends_with("_time")).collect();
    assert_eq!(time, ["begin_time", "end_time", "begin_time", "end_time"]);
    assert!(Phone::holds(&world, "new.md"));
}

// The app can leave the screen before its engine starts.
#[tokio::test]
async fn an_engine_that_was_not_started_is_away() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    assert!(app.engine.is_away());

    app.engine.leave();
    app.started().await;
    assert!(app.engine.is_away());

    app.engine.came_back();
    assert!(!app.engine.is_away());
}
