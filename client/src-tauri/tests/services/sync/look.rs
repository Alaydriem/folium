use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Duration, Instant, SystemTime};

use common::errors::SyncError;
use common::structs::SyncState;
use common::structs::sync::backend::{Credentials, StopFlag};
use common::traits::SyncBackend;
use folium_lib::services::sync::{
    HttpTransport, Look, Looked, PlainHttp, Schedule, Surface, SyncBackendType, Trigger,
};
use tokio::sync::mpsc;
use tokio::time::Instant as Moment;
use tokio_util::sync::CancellationToken;

use super::engine_app::EngineApp;
use super::git::http::web_server::WebServer;
use super::git::sandbox::Sandbox;
use super::world::World;

struct Clock {
    start: Moment,
}

impl Clock {
    fn new() -> Self {
        Self {
            start: Moment::now(),
        }
    }

    fn at(&self, seconds: u64) -> Moment {
        self.start + Duration::from_secs(seconds)
    }

    // A schedule whose first sync ended at the start.
    fn synced(&self, surface: Surface) -> Schedule {
        let idle = Duration::from_secs(30);
        let mut schedule = Schedule::new(self.start, idle, Schedule::PERIOD);
        schedule.surface(self.start, Some(surface));
        schedule.started();
        schedule.finished(self.start, None);
        schedule
    }
}

#[test]
fn a_look_waits_as_long_as_the_window_and_the_failures_say() {
    let seconds = |surface, failures| Look::period(surface, failures).as_secs();

    assert_eq!(seconds(Surface::Open, 0), 30);
    assert_eq!(seconds(Surface::Hidden, 0), 120);
    assert_eq!(seconds(Surface::Phone, 0), 60);
    let after: Vec<u64> = (1..=6).map(|n| seconds(Surface::Open, n)).collect();
    assert_eq!(after, [60, 120, 240, 480, 600, 600]);
    assert_eq!(seconds(Surface::Hidden, u32::MAX), 600);
}

#[test]
fn there_is_no_look_before_the_first_sync_ended_or_during_one() {
    let clock = Clock::new();
    let mut schedule = Schedule::new(clock.start, Duration::from_secs(30), Schedule::PERIOD);
    schedule.surface(clock.start, Some(Surface::Open));
    assert_eq!(schedule.look_due(), None);
    schedule.started();
    assert_eq!(schedule.look_due(), None);

    schedule.finished(clock.at(2), None);
    assert_eq!(schedule.look_due(), Some(clock.at(30)));

    schedule.started();
    assert_eq!(schedule.look_due(), None);
}

#[test]
fn a_new_id_brings_a_sync_at_once_and_the_full_sync_stays() {
    let clock = Clock::new();
    let mut schedule = clock.synced(Surface::Open);
    assert_eq!(schedule.look_due(), Some(clock.at(30)));

    schedule.looked(clock.at(30), Looked::Same);
    assert_eq!(schedule.due(), clock.at(300));
    assert_eq!(schedule.look_due(), Some(clock.at(60)));

    schedule.looked(clock.at(60), Looked::New);
    assert_eq!(schedule.due(), clock.at(60));
}

#[test]
fn looks_that_fail_come_less_often_and_a_good_one_ends_that() {
    let clock = Clock::new();
    let mut schedule = clock.synced(Surface::Open);

    schedule.looked(clock.at(30), Looked::Failed);
    assert_eq!(schedule.look_due(), Some(clock.at(90)));
    schedule.looked(clock.at(90), Looked::Failed);
    assert_eq!(schedule.look_due(), Some(clock.at(210)));
    schedule.looked(clock.at(210), Looked::Skipped);
    assert_eq!(schedule.look_due(), Some(clock.at(330)));

    // A sync that did not reach the server does not put off a look that waits long.
    schedule.started();
    schedule.finished(clock.at(300), None);
    assert_eq!(schedule.look_due(), Some(clock.at(330)));

    schedule.looked(clock.at(330), Looked::Same);
    assert_eq!(schedule.look_due(), Some(clock.at(360)));
}

#[test]
fn a_full_sync_that_reached_the_server_ends_the_long_wait() {
    let clock = Clock::new();
    let mut schedule = clock.synced(Surface::Open);
    schedule.looked(clock.at(30), Looked::Failed);
    schedule.looked(clock.at(90), Looked::Failed);
    assert_eq!(schedule.look_due(), Some(clock.at(210)));

    schedule.started();
    schedule.reached_server();
    schedule.finished(clock.at(130), None);

    assert_eq!(schedule.look_due(), Some(clock.at(150)));
}

#[test]
fn a_server_that_asks_to_wait_gets_ten_minutes_at_once() {
    let clock = Clock::new();
    let mut schedule = clock.synced(Surface::Open);

    schedule.looked(clock.at(30), Looked::HeldBack);
    assert_eq!(schedule.look_due(), Some(clock.at(630)));

    schedule.started();
    schedule.reached_server();
    schedule.finished(clock.at(300), None);
    assert_eq!(schedule.look_due(), Some(clock.at(630)));

    schedule.looked(clock.at(630), Looked::Same);
    assert_eq!(schedule.look_due(), Some(clock.at(660)));

    // Also a phone that comes back to the screen waits.
    schedule.looked(clock.at(660), Looked::HeldBack);
    schedule.surface(clock.at(661), None);
    schedule.surface(clock.at(662), Some(Surface::Phone));
    assert_eq!(schedule.look_due(), Some(clock.at(1260)));
}

#[test]
fn a_look_that_ends_off_the_screen_starts_nothing() {
    let clock = Clock::new();
    let mut schedule = clock.synced(Surface::Phone);

    schedule.surface(clock.at(61), None);
    schedule.looked(clock.at(62), Looked::New);

    assert_eq!(schedule.due(), clock.at(300));
}

#[test]
fn a_phone_does_not_look_while_folium_is_away_and_looks_at_once_on_return() {
    let clock = Clock::new();
    let mut schedule = clock.synced(Surface::Phone);
    assert_eq!(schedule.look_due(), Some(clock.at(60)));

    schedule.surface(clock.at(10), None);
    assert_eq!(schedule.look_due(), None);
    assert_eq!(schedule.due(), clock.at(300));

    schedule.surface(clock.at(20), Some(Surface::Phone));
    assert_eq!(schedule.look_due(), Some(clock.at(20)));
}

#[test]
fn slow_looks_come_every_two_minutes_and_the_usual_times_come_back() {
    let clock = Clock::new();
    for surface in [Surface::Open, Surface::Hidden, Surface::Phone] {
        let mut schedule = clock.synced(surface);

        schedule.set_slow(true);
        assert_eq!(schedule.look_due(), Some(clock.at(120)), "{surface:?}");
        schedule.looked(clock.at(120), Looked::Same);
        assert_eq!(schedule.look_due(), Some(clock.at(240)), "{surface:?}");
        assert_eq!(schedule.due(), clock.at(300));
    }
    let mut schedule = clock.synced(Surface::Open);
    schedule.set_slow(true);
    schedule.set_slow(false);
    assert_eq!(schedule.look_due(), Some(clock.at(30)));

    // Off the screen a phone does not look, slow or not.
    schedule.set_slow(true);
    schedule.surface(clock.at(10), None);
    assert_eq!(schedule.look_due(), None);
}

#[test]
fn ten_repos_never_look_in_the_same_second() {
    let clock = Clock::new();
    let mut repos: Vec<Schedule> = (0..10)
        .map(|place| {
            let mut schedule = clock.synced(Surface::Open);
            schedule.spread(clock.start, place);
            schedule.started();
            // Their first syncs take different times.
            schedule.finished(clock.at(u64::from(place) * 7 % 13), None);
            schedule
        })
        .collect();

    for _ in 0..3 {
        let mut due: Vec<Moment> = repos
            .iter()
            .map(|r| r.look_due().expect("a look"))
            .collect();
        for (schedule, due) in repos.iter_mut().zip(&due) {
            schedule.looked(*due, Looked::Same);
            let next = schedule.look_due().expect("a look");
            // A time on the grid can be off by a few nanoseconds.
            assert!(next - *due <= Duration::from_millis(30_001));
        }
        due.sort();
        for pair in due.windows(2) {
            assert!(pair[1] - pair[0] >= Duration::from_secs(1), "{due:?}");
        }
    }
}

// Counts the looks that began and the ones that ended or were dropped.
#[derive(Clone, Default)]
struct Looks {
    began: Arc<AtomicU32>,
    ended: Arc<AtomicU32>,
}

struct Ended(Arc<AtomicU32>);

impl Drop for Ended {
    fn drop(&mut self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

impl Looks {
    // Drives a schedule whose looks never end by themselves.
    fn drive(&self, hidden: Arc<AtomicBool>) -> (mpsc::Sender<Trigger>, CancellationToken) {
        let (send, receive) = mpsc::channel(16);
        let cancel = CancellationToken::new();
        let schedule = Schedule::new(Moment::now(), Duration::from_secs(30), Schedule::PERIOD);
        let surface = move || match hidden.load(Ordering::SeqCst) {
            true => Some(Surface::Hidden),
            false => Some(Surface::Open),
        };
        let looks = self.clone();
        let look = move || {
            looks.began.fetch_add(1, Ordering::SeqCst);
            let ended = Ended(looks.ended.clone());
            async move {
                let _ended = ended;
                std::future::pending::<Looked>().await
            }
        };
        let sync = || async { (None, true) };
        tokio::spawn(schedule.drive(receive, cancel.clone(), sync, surface, look));
        (send, cancel)
    }

    async fn after(&self, seconds: u64) -> (u32, u32) {
        tokio::time::sleep(Duration::from_secs(seconds)).await;
        let count = |n: &AtomicU32| n.load(Ordering::SeqCst);
        (count(&self.began), count(&self.ended))
    }
}

#[tokio::test(start_paused = true)]
async fn slow_looks_wait_two_minutes_also_while_the_window_is_open() {
    let looks = Looks::default();
    let (send, cancel) = looks.drive(Arc::default());
    send.send(Trigger::Slow(true)).await.unwrap();

    assert_eq!(looks.after(100).await, (0, 0));
    assert_eq!(looks.after(21).await, (1, 0));
    cancel.cancel();
}

#[tokio::test(start_paused = true)]
async fn a_window_that_is_shown_again_does_not_wait_out_the_long_period() {
    let looks = Looks::default();
    let hidden = Arc::new(AtomicBool::new(true));
    let (send, cancel) = looks.drive(hidden.clone());
    assert_eq!(looks.after(50).await, (0, 0));

    hidden.store(false, Ordering::SeqCst);
    send.send(Trigger::Surface).await.unwrap();

    assert_eq!(looks.after(1).await, (1, 0));
    cancel.cancel();
}

#[test]
fn the_same_id_starts_one_sync_only() {
    let look = Look::new();

    assert_eq!(look.judge(Some("b"), Some("a")), Looked::New);
    // The sync for it did not get as far as the fetch.
    assert_eq!(look.judge(Some("b"), Some("a")), Looked::Same);
    assert_eq!(look.judge(Some("c"), Some("a")), Looked::New);
    // What this device fetched or sent is known.
    assert_eq!(look.judge(Some("d"), Some("d")), Looked::Same);
    assert_eq!(look.judge(None, None), Looked::Same);
}

// Each file and folder under `root`, a file with its bytes and the time of its last change.
struct Folder;

impl Folder {
    fn state(root: &Path) -> BTreeMap<PathBuf, Option<(Vec<u8>, SystemTime)>> {
        let mut found = BTreeMap::new();
        let mut folders = vec![root.to_path_buf()];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(folder).expect("folder").map(Result::unwrap) {
                let path = entry.path();
                // NTFS writes the time of a folder late, so only its name counts.
                let file = match path.is_dir() {
                    true => {
                        folders.push(path.clone());
                        None
                    }
                    false => {
                        let changed = fs::metadata(&path).expect("metadata").modified();
                        Some((fs::read(&path).expect("file"), changed.expect("time")))
                    }
                };
                found.insert(path, file);
            }
        }
        found
    }
}

// A server that serves the remote of a sandbox and takes no login.
struct Served;

impl Served {
    fn at(sandbox: &Sandbox, world: &World<'_>) -> WebServer {
        let server = WebServer::git(sandbox.remote(), None);
        world
            .pc
            .git(&["remote", "set-url", "origin", &server.url()]);
        server
    }
}

#[test]
fn a_look_reads_no_file_of_the_repo_and_writes_nothing() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    world.phone.write("beds.md", "beds and paths\n");
    world.phone.sync();
    let server = Served::at(&sandbox, &world);
    let mut backend = SyncBackendType::open(&world.pc.root).unwrap();
    let before = Folder::state(&world.pc.root);

    // No other handle can read the note while this one is open.
    #[cfg(windows)]
    let held = {
        use std::os::windows::fs::OpenOptionsExt;
        fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(world.pc.root.join("beds.md"))
            .unwrap()
    };
    let remote = backend.remote_tip(None).unwrap().expect("a tip");
    let tracked = backend.tracked_tip().unwrap().expect("a tracked tip");
    #[cfg(windows)]
    drop(held);

    assert_eq!(remote, world.phone.git(&["rev-parse", "HEAD"]).trim());
    assert_ne!(remote, tracked);
    let after = Folder::state(&world.pc.root);
    let changed: Vec<&PathBuf> = before
        .keys()
        .chain(after.keys())
        .filter(|path| before.get(*path) != after.get(*path))
        .collect();
    assert!(changed.is_empty(), "{changed:?}");
    // One small request: the list of the branches, and no transfer.
    let seen: Vec<String> = server.seen().into_iter().map(|r| r.method).collect();
    assert_eq!(seen, ["GET"]);
}

#[tokio::test]
async fn a_new_id_is_found_once_and_a_push_of_this_device_is_known() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let app = world.app();
    app.sync().await;
    let look = Look::new();
    assert_eq!(app.engine.look(EngineApp::REPO, &look).await, Looked::Same);

    fs::write(world.pc.root.join("seeds.md"), "seeds\n").unwrap();
    app.sync().await;
    assert_eq!(app.engine.look(EngineApp::REPO, &look).await, Looked::Same);

    world.phone.merge();
    world.phone.write("beds.md", "beds and paths\n");
    world.phone.sync();
    assert_eq!(app.engine.look(EngineApp::REPO, &look).await, Looked::New);
    assert_eq!(app.engine.look(EngineApp::REPO, &look).await, Looked::Same);
    assert_eq!(world.pc.text("beds.md"), "beds\n");
}

#[tokio::test]
async fn a_look_during_a_sync_does_nothing() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let (asked, go) = (
        Arc::new(AtomicBool::new(false)),
        Arc::new(AtomicBool::new(false)),
    );
    let (here, on, remote) = (asked.clone(), go.clone(), sandbox.remote());
    let server = WebServer::answering(move |request| {
        here.store(true, Ordering::SeqCst);
        let started = Instant::now();
        while !on.load(Ordering::SeqCst) && started.elapsed() < Duration::from_secs(20) {
            std::thread::sleep(Duration::from_millis(5));
        }
        WebServer::serve(&remote, request)
    });
    world
        .pc
        .git(&["remote", "set-url", "origin", &server.url()]);
    let app = world.app();
    let engine = app.engine.clone();
    let sync = tokio::spawn(async move { engine.sync_now(EngineApp::REPO).await.unwrap() });
    while !asked.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_millis(5)).await;
    }

    let looked = app.engine.look(EngineApp::REPO, &Look::new()).await;
    go.store(true, Ordering::SeqCst);

    assert_eq!(looked, Looked::Skipped);
    sync.await.unwrap();
}

#[tokio::test]
async fn over_the_limit_a_look_removes_nothing_and_the_question_stays() {
    let sandbox = Sandbox::new(false);
    let names: Vec<String> = (0..40).map(|n| format!("plant{n}.md")).collect();
    let files: Vec<(&str, &[u8])> = names.iter().map(|n| (n.as_str(), &b"x\n"[..])).collect();
    let mut world = World::new(&sandbox, &files);
    let app = world.app();
    app.sync().await;
    for name in &names[..30] {
        world.phone.remove(name);
    }
    world.phone.sync();
    let look = Look::new();

    assert_eq!(app.engine.look(EngineApp::REPO, &look).await, Looked::New);
    assert!(names.iter().all(|name| world.pc.exists(name)));

    let asked = app.sync().await;
    assert!(matches!(
        &asked,
        SyncState::NeedsYou {
            deletions: Some(_),
            ..
        }
    ));
    assert_eq!(app.engine.look(EngineApp::REPO, &look).await, Looked::Same);
    assert_eq!(app.state().await, asked);
    assert!(names.iter().all(|name| world.pc.exists(name)));
}

#[tokio::test]
async fn a_look_that_fails_is_not_shown_as_a_fault_of_the_sync() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let app = world.app();
    let synced = app.sync().await;
    let server = WebServer::status("500 Internal Server Error");
    world
        .pc
        .git(&["remote", "set-url", "origin", &server.url()]);

    let looked = app.engine.look(EngineApp::REPO, &Look::new()).await;

    assert_eq!(looked, Looked::Failed);
    assert_eq!(app.state().await, synced);
}

#[test]
fn a_look_ends_within_twenty_seconds_when_the_server_says_nothing() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let silent = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/repo.git", silent.local_addr().unwrap());
    std::thread::spawn(move || {
        for mut stream in silent.incoming().flatten() {
            std::thread::spawn(move || {
                let mut rest = Vec::new();
                let _ = stream.read_to_end(&mut rest);
            });
        }
    });
    world.pc.git(&["remote", "set-url", "origin", &url]);
    let mut backend = SyncBackendType::open(&world.pc.root).unwrap();
    let started = Instant::now();

    assert!(backend.remote_tip(None).is_err());

    assert!(
        started.elapsed() < Duration::from_secs(22),
        "{:?}",
        started.elapsed()
    );
}

#[test]
fn a_look_does_not_take_the_token_to_another_server() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let other = WebServer::git(sandbox.remote(), Some("Basic Z2l0OmEtdG9rZW4="));
    // Another name is another server, also on this device.
    let place = other.origin().replace("127.0.0.1", "localhost");
    let first = WebServer::moving_to(place, true);
    world.pc.git(&["remote", "set-url", "origin", &first.url()]);
    let mut backend = SyncBackendType::open(&world.pc.root).unwrap();
    backend.set_credentials(Credentials {
        username: None,
        token: Some("a-token".into()),
    });

    assert!(backend.remote_tip(None).is_err());

    assert!(!first.seen().is_empty());
    assert!(other.seen().is_empty());
}

// A folder can be on a drive that does not answer, so its look ends with a stop as any other.
#[test]
fn a_stopped_look_reads_no_folder() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let mut backend = SyncBackendType::open(&world.pc.root).unwrap();
    let stop = StopFlag::new();
    stop.stop();
    backend.set_stop(stop);

    let tip = backend.remote_tip(None);
    let looked = backend.look(&sandbox.remote_url());

    assert!(matches!(tip, Err(SyncError::Stopped)), "{tip:?}");
    assert!(matches!(looked, Err(SyncError::Stopped)), "{looked:?}");
}

// The transport that a phone uses, which is not the one of libgit2.
#[test]
fn a_look_through_the_web_client_of_the_app_is_one_request() {
    HttpTransport::install(PlainHttp::ThisDevice).unwrap();
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let server = Served::at(&sandbox, &world);
    let mut backend = SyncBackendType::open(&world.pc.root).unwrap();

    let remote = backend.remote_tip(None).unwrap();

    assert_eq!(remote, backend.tracked_tip().unwrap());
    let seen: Vec<String> = server.seen().into_iter().map(|r| r.method).collect();
    assert_eq!(seen, ["GET"]);
}

// A made-up credential helper, which writes down each time it is asked.
struct Helper {
    calls: PathBuf,
}

impl Helper {
    // Base64 of "git:made-up".
    const LOGIN: &str = "Basic Z2l0Om1hZGUtdXA=";

    fn named_in(sandbox: &Sandbox) -> Self {
        let folder = sandbox.path().join("helper");
        fs::create_dir_all(&folder).unwrap();
        let calls = folder.join("calls.txt");
        #[cfg(windows)]
        let (program, text) = (
            folder.join("helper.cmd"),
            "@echo off\r\necho x>>\"%~dp0calls.txt\"\r\necho username=git\r\necho password=made-up\r\n",
        );
        #[cfg(not(windows))]
        let (program, text) = (
            folder.join("helper.sh"),
            "#!/bin/sh\necho x >> \"$(dirname \"$0\")/calls.txt\"\necho username=git\necho password=made-up\n",
        );
        fs::write(&program, text).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
        }
        let config = sandbox.path().join("home").join(".gitconfig");
        let mut settings = fs::read_to_string(&config).unwrap();
        let program = program.to_string_lossy().replace('\\', "/");
        settings.push_str(&format!("[credential]\n\thelper = {program}\n"));
        fs::write(config, settings).unwrap();
        Self { calls }
    }

    fn calls(&self) -> usize {
        fs::read_to_string(&self.calls).map_or(0, |text| text.lines().count())
    }
}

#[tokio::test]
async fn a_look_never_calls_the_helper_and_uses_what_it_gave_the_last_good_sync() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let helper = Helper::named_in(&sandbox);
    let closed = Arc::new(AtomicBool::new(false));
    let (shut, remote) = (closed.clone(), sandbox.remote());
    let server = WebServer::answering(move |request| {
        if shut.load(Ordering::SeqCst) || request.login.as_deref() != Some(Helper::LOGIN) {
            let asks = "WWW-Authenticate: Basic realm=\"t\"";
            return WebServer::reply("401 Unauthorized", asks, b"");
        }
        WebServer::serve(&remote, request)
    });
    world
        .pc
        .git(&["remote", "set-url", "origin", &server.url()]);
    let app = world.app();
    let look = Look::new();
    let looked = || app.engine.look(EngineApp::REPO, &look);

    assert_eq!(looked().await, Looked::Skipped);
    let requests = server.seen().len();
    assert_eq!(looked().await, Looked::Skipped);
    assert_eq!((helper.calls(), server.seen().len()), (0, requests));

    app.sync().await;
    let by_sync = helper.calls();
    assert!(by_sync > 0);
    assert_eq!(looked().await, Looked::Same);
    world.phone.write("beds.md", "beds and paths\n");
    world.phone.sync();
    assert_eq!(looked().await, Looked::New);
    assert_eq!(helper.calls(), by_sync);

    // A refused login is dropped.
    closed.store(true, Ordering::SeqCst);
    assert_eq!(looked().await, Looked::Failed);
    assert_eq!(looked().await, Looked::Skipped);
    assert_eq!(helper.calls(), by_sync);
}

#[tokio::test]
async fn an_ssh_remote_gets_no_look() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let app = world.app();
    for address in [
        "ssh://git@example.invalid/garden.git",
        "git@example.invalid:garden.git",
    ] {
        world.pc.git(&["remote", "set-url", "origin", address]);

        let looked = app.engine.look(EngineApp::REPO, &Look::new()).await;

        assert_eq!(looked, Looked::Skipped, "{address}");
    }
}

#[tokio::test]
async fn a_repo_whose_folder_is_gone_gets_no_look() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    let app = world.app();
    fs::rename(&world.pc.root, sandbox.path().join("moved")).unwrap();

    let looked = app.engine.look(EngineApp::REPO, &Look::new()).await;

    assert_eq!(looked, Looked::Skipped);
}

struct Refusal;

impl Refusal {
    const STATUSES: [&str; 2] = ["429 Too Many Requests", "403 Forbidden"];

    async fn check() {
        let sandbox = Sandbox::new(false);
        let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
        let app = world.app();
        for status in Self::STATUSES {
            let server = WebServer::status(status);
            world
                .pc
                .git(&["remote", "set-url", "origin", &server.url()]);

            let looked = app.engine.look(EngineApp::REPO, &Look::new()).await;

            assert_eq!(looked, Looked::HeldBack, "{status}");
        }
    }
}

#[tokio::test]
async fn a_429_or_a_403_asks_the_look_to_wait() {
    Refusal::check().await;
}

#[tokio::test]
async fn a_429_or_a_403_asks_the_look_to_wait_also_on_a_phone() {
    HttpTransport::install(PlainHttp::ThisDevice).unwrap();
    Refusal::check().await;
}

// The real app, with no save and no sync by hand: only a look can bring the change before the
// full sync at five minutes.
#[tokio::test]
async fn a_change_of_another_device_arrives_by_a_look_later_when_the_looks_are_slow() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    drop(world.app());
    let app = EngineApp::on_a_computer(&world.data);
    app.started().await;
    app.engine.slow_looks(EngineApp::REPO, true);
    world.phone.write("beds.md", "beds and paths\n");
    world.phone.sync();

    tokio::time::sleep(Duration::from_secs(33)).await;
    assert_eq!(world.pc.text("beds.md"), "beds\n");

    app.engine.slow_looks(EngineApp::REPO, false);
    let started = Instant::now();
    while world.pc.text("beds.md") != "beds and paths\n" {
        assert!(
            started.elapsed() < Duration::from_secs(45),
            "no change came"
        );
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    app.engine.stop().await;
}

#[tokio::test]
async fn a_look_takes_the_login_of_the_helper_before_a_token_that_was_refused() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    Helper::named_in(&sandbox);
    let remote = sandbox.remote();
    let server = WebServer::answering(move |request| {
        if request.login.as_deref() != Some(Helper::LOGIN) {
            let asks = "WWW-Authenticate: Basic realm=\"t\"";
            return WebServer::reply("401 Unauthorized", asks, b"");
        }
        WebServer::serve(&remote, request)
    });
    world
        .pc
        .git(&["remote", "set-url", "origin", &server.url()]);
    let app = world.app();
    app.tokens
        .set(EngineApp::REPO, "made-up-old-token")
        .unwrap();
    app.sync().await;

    let before = server.logins().len();
    let look = Look::new();
    let looked = app.engine.look(EngineApp::REPO, &look).await;

    assert_eq!(looked, Looked::Same);
    let given = server.logins().split_off(before);
    assert!(
        given.iter().all(|login| login == Helper::LOGIN),
        "{given:?}"
    );
}

#[test]
fn a_look_at_an_empty_folder_repository_gives_no_tip() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beds.md", b"beds\n")]);
    sandbox.git(sandbox.path(), &["init", "--bare", "-q", "empty.git"]);
    let empty = sandbox.path().join("empty.git");
    world
        .pc
        .git(&["remote", "set-url", "origin", &empty.to_string_lossy()]);
    let mut backend = SyncBackendType::open(&world.pc.root).unwrap();

    assert_eq!(backend.remote_tip(None).unwrap(), None);
}
