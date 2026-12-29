use std::fs;
use std::net::TcpListener;
use std::time::Duration;

use common::structs::{Repo, RepoSettings};
use folium_lib::services::sync::{Looked, Schedule, Trigger};
use tokio::time::Instant;

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;
use super::world::World;

struct Clock {
    start: Instant,
}

impl Clock {
    const PAUSE: Duration = Duration::from_secs(300);

    fn new() -> Self {
        Self {
            start: Instant::now(),
        }
    }

    fn at(&self, seconds: u64) -> Instant {
        self.start + Duration::from_secs(seconds)
    }

    // A schedule that has done the sync at start.
    fn started(&self) -> Schedule {
        let mut schedule = Schedule::new(self.start, Self::PAUSE, Schedule::PERIOD);
        schedule.started();
        schedule.finished(self.start, None);
        schedule
    }

    fn typing_without_rest(&self, schedule: &mut Schedule, from: u64, to: u64) {
        for second in (from..to).step_by(60) {
            schedule.trigger(self.at(second), Trigger::Typed);
        }
    }
}

#[test]
fn typing_is_due_after_the_pause_and_each_save_moves_it() {
    let clock = Clock::new();
    let mut schedule = clock.started();

    schedule.trigger(clock.at(10), Trigger::Typed);
    assert_eq!(schedule.due(), clock.at(310));

    schedule.trigger(clock.at(200), Trigger::Typed);
    assert_eq!(schedule.due(), clock.at(500));
}

#[test]
fn the_pause_of_the_notebook_counts_for_typing() {
    let clock = Clock::new();
    let mut schedule = clock.started();

    schedule.trigger(clock.at(1), Trigger::Idle(Duration::from_secs(60)));
    schedule.trigger(clock.at(10), Trigger::Typed);

    assert_eq!(schedule.due(), clock.at(70));
}

#[test]
fn typing_with_no_rest_is_due_thirty_minutes_after_the_first_save() {
    let clock = Clock::new();
    let mut schedule = clock.started();

    clock.typing_without_rest(&mut schedule, 10, 1800);

    assert_eq!(schedule.due(), clock.at(1810));
}

#[test]
fn leaving_makes_a_waiting_change_due_at_once() {
    let clock = Clock::new();
    for change in [Trigger::Typed, Trigger::Changed] {
        let mut schedule = clock.started();
        schedule.trigger(clock.at(10), change);

        schedule.trigger(clock.at(20), Trigger::Left);

        assert_eq!(schedule.due(), clock.at(20), "{change:?}");
    }
}

#[test]
fn leaving_with_no_change_does_nothing() {
    let clock = Clock::new();
    let mut schedule = clock.started();

    schedule.trigger(clock.at(20), Trigger::Left);
    assert_eq!(schedule.due(), clock.at(300));

    // After the sync of a change there is none left to send.
    schedule.trigger(clock.at(30), Trigger::Typed);
    schedule.started();
    schedule.finished(clock.at(40), None);
    schedule.trigger(clock.at(50), Trigger::Left);
    assert_eq!(schedule.due(), clock.at(340));
}

#[test]
fn a_change_that_is_not_typing_is_due_after_thirty_seconds() {
    let clock = Clock::new();
    let mut schedule = clock.started();

    schedule.trigger(clock.at(10), Trigger::Changed);
    assert_eq!(schedule.due(), clock.at(40));

    // Also while typing waits.
    let mut schedule = clock.started();
    schedule.trigger(clock.at(10), Trigger::Typed);
    schedule.trigger(clock.at(60), Trigger::Changed);
    assert_eq!(schedule.due(), clock.at(90));
}

#[test]
fn the_run_of_each_five_minutes_waits_while_typing_waits() {
    let clock = Clock::new();
    let mut schedule = clock.started();

    schedule.trigger(clock.at(290), Trigger::Typed);
    assert_eq!(schedule.due(), clock.at(590));

    schedule.started();
    schedule.finished(clock.at(590), None);
    assert_eq!(schedule.due(), clock.at(890));
}

#[test]
fn news_from_the_server_and_sync_now_run_at_once_while_typing() {
    let clock = Clock::new();
    let mut schedule = clock.started();
    schedule.trigger(clock.at(10), Trigger::Typed);
    schedule.looked(clock.at(60), Looked::New);
    assert_eq!(schedule.due(), clock.at(60));

    let mut schedule = clock.started();
    schedule.trigger(clock.at(10), Trigger::Typed);
    schedule.trigger(clock.at(70), Trigger::Now);
    assert_eq!(schedule.due(), clock.at(70));
}

#[test]
fn coming_back_while_typing_waits_only_looks_at_the_server() {
    let clock = Clock::new();
    let mut schedule = clock.started();
    schedule.trigger(clock.at(10), Trigger::Typed);

    schedule.trigger(clock.at(20), Trigger::Back);

    assert_eq!(schedule.due(), clock.at(310));
    assert_eq!(schedule.look_due(), Some(clock.at(20)));

    // Where the server cannot be looked at, the typing is waited for.
    schedule.looked(clock.at(20), Looked::Skipped);
    assert_eq!(schedule.due(), clock.at(310));
}

#[test]
fn coming_back_with_nothing_typed_is_due_at_once() {
    let clock = Clock::new();
    let mut schedule = clock.started();

    schedule.trigger(clock.at(20), Trigger::Back);

    assert_eq!(schedule.due(), clock.at(20));
}

#[test]
fn coming_back_ends_the_wait_after_failed_looks() {
    let clock = Clock::new();
    let mut usual = clock.started();
    usual.looked(clock.at(40), Looked::Skipped);
    let mut schedule = clock.started();
    schedule.trigger(clock.at(10), Trigger::Typed);
    for _ in 0..3 {
        schedule.looked(clock.at(20), Looked::Failed);
    }

    schedule.trigger(clock.at(30), Trigger::Back);
    schedule.looked(clock.at(40), Looked::Skipped);

    assert_eq!(schedule.look_due(), usual.look_due());
}

#[test]
fn a_notebook_that_cannot_be_looked_at_still_runs_after_thirty_minutes_of_typing() {
    let clock = Clock::new();
    let mut schedule = clock.started();

    for second in (10..1800).step_by(60) {
        schedule.trigger(clock.at(second), Trigger::Typed);
        schedule.looked(clock.at(second), Looked::Skipped);
    }

    assert_eq!(schedule.due(), clock.at(1810));
}

#[test]
fn after_a_sync_the_first_typing_is_forgotten() {
    let clock = Clock::new();
    let mut schedule = clock.started();
    schedule.trigger(clock.at(10), Trigger::Typed);
    schedule.started();
    // A save during the sync counts from its own time.
    schedule.finished(clock.at(400), None);

    clock.typing_without_rest(&mut schedule, 1700, 1900);

    assert_eq!(schedule.due(), clock.at(1700 + 180 + 300));
}

// The notebook of an app that runs, with its first sync done and the usual pause.
async fn running<'a>(world: &World<'a>) -> EngineApp {
    let app = world.app();
    app.started().await;
    app
}

fn typed(app: &EngineApp, world: &World<'_>, path: &str) {
    fs::write(world.pc.root.join(path), "words\n").unwrap();
    EngineApp::tell_saved(&app.events, path);
}

#[tokio::test]
async fn leaving_right_after_a_save_makes_a_version_at_once() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = running(&world).await;

    typed(&app, &world, "left.md");
    app.engine.note_left(Some(EngineApp::REPO));

    world.wait_for("left.md").await;
    app.engine.stop().await;
}

#[tokio::test]
async fn hiding_the_window_counts_as_leaving() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = running(&world).await;

    typed(&app, &world, "hidden.md");
    app.engine.window_hidden(true);

    world.wait_for("hidden.md").await;
    app.engine.stop().await;
}

#[tokio::test]
async fn quitting_keeps_a_version_and_sends_nothing() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = running(&world).await;
    let (head, remote) = (world.head(), world.remote_tip());
    typed(&app, &world, "quit.md");

    app.engine.stop().await;

    assert_ne!(world.head(), head);
    let held = world.pc.git(&["ls-tree", "-r", "--name-only", "HEAD"]);
    assert!(held.contains("quit.md"), "{held}");
    assert_eq!(world.remote_tip(), remote);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_quit_while_a_sync_waits_for_the_server_still_keeps_a_version_and_is_quick() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    // A server that takes the call and never answers.
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/r.git", listener.local_addr().unwrap());
    let (seen, connected) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut held = Vec::new();
        for stream in listener.incoming() {
            held.push(stream);
            let _ = seen.send(());
        }
    });
    world.pc.git(&["remote", "set-url", "origin", &url]);
    app.engine.start().await;
    connected.recv_timeout(Duration::from_secs(2)).unwrap();
    typed(&app, &world, "held.md");

    let begun = std::time::Instant::now();
    app.engine.stop().await;

    assert!(
        begun.elapsed() < Duration::from_secs(2),
        "{:?}",
        begun.elapsed()
    );
    let held = world.pc.git(&["ls-tree", "-r", "--name-only", "HEAD"]);
    assert!(held.contains("held.md"), "{held}");
}

struct Stored;

impl Stored {
    // A list as a version from before the mark wrote it.
    fn old(world: &World<'_>, seconds: &[u32]) {
        let repos: Vec<serde_json::Value> = seconds
            .iter()
            .enumerate()
            .map(|(at, secs)| {
                let mut repo = serde_json::to_value(Repo {
                    id: format!("n{at}"),
                    name: "Garden".to_string(),
                    root: world.pc.root.join(format!("n{at}")).display().to_string(),
                    missing: false,
                    settings: RepoSettings {
                        sync_idle_secs: *secs,
                        ..RepoSettings::default()
                    },
                })
                .unwrap();
                repo["settings"]
                    .as_object_mut()
                    .unwrap()
                    .remove("pause_moved");
                repo
            })
            .collect();
        fs::create_dir_all(&world.data).unwrap();
        fs::write(
            world.data.join("repos.json"),
            serde_json::to_vec(&repos).unwrap(),
        )
        .unwrap();
    }

    async fn pauses(app: &EngineApp) -> Vec<u32> {
        let repos = app.repos.list().await.unwrap();
        repos.iter().map(|r| r.settings.sync_idle_secs).collect()
    }
}

#[tokio::test]
async fn an_old_pause_of_thirty_seconds_becomes_five_minutes_once() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    Stored::old(&world, &[30, 60]);

    let app = EngineApp::open(&world.data);
    assert_eq!(Stored::pauses(&app).await, [300, 60]);

    // A second start, after nothing was changed.
    let app = EngineApp::open(&world.data);
    assert_eq!(Stored::pauses(&app).await, [300, 60]);

    let repo = app.repos.get("n0").await.unwrap();
    let mut settings = repo.settings.clone();
    settings.sync_idle_secs = 30;
    // The page sends no mark back.
    settings.pause_moved = false;
    app.repos.update("n0", repo.name, settings).await.unwrap();

    let app = EngineApp::open(&world.data);
    assert_eq!(Stored::pauses(&app).await, [30, 60]);
}

#[cfg(windows)]
#[test]
fn only_the_message_of_going_to_sleep_is_taken_as_sleep() {
    use folium_lib::tray::PowerWatch;
    use windows::Win32::UI::WindowsAndMessaging::{
        PBT_APMRESUMEAUTOMATIC, PBT_APMSUSPEND, WM_CLOSE, WM_POWERBROADCAST,
    };

    let suspend = PBT_APMSUSPEND as usize;
    assert!(PowerWatch::suspends(WM_POWERBROADCAST, suspend));
    assert!(!PowerWatch::suspends(
        WM_POWERBROADCAST,
        PBT_APMRESUMEAUTOMATIC as usize
    ));
    assert!(!PowerWatch::suspends(WM_CLOSE, suspend));
}
