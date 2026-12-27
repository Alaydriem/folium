use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use common::request::SaveRequest;
use common::response::SaveOutcome;
use common::structs::sync::backend::{PushResult, StopFlag};
use common::structs::{AppEvent, RepoPath, SyncState};
use folium_lib::services::files::TextDiff;
use tokio::task::JoinHandle;

use super::engine_app::EngineApp;
use super::git::http::web_server::WebServer;
use super::git::sandbox::Sandbox;
use super::unsent::Waiting;
use super::world::World;

// A git server that keeps the first push waiting until it is let go.
struct SlowServer {
    server: WebServer,
    waits: Arc<AtomicBool>,
    go: Arc<AtomicBool>,
}

impl SlowServer {
    const WAIT: Duration = Duration::from_secs(20);

    // `answer` is what the held push gets, or None for the answer of git.
    fn new(sandbox: &Sandbox, answer: Option<&'static str>) -> Self {
        let (waits, go) = (
            Arc::new(AtomicBool::new(false)),
            Arc::new(AtomicBool::new(false)),
        );
        let (here, on) = (waits.clone(), go.clone());
        let remote = sandbox.remote();
        let server = WebServer::answering(move |request| {
            let push = request.method == "POST" && request.target.ends_with("git-receive-pack");
            if push && !here.swap(true, Ordering::SeqCst) {
                let started = Instant::now();
                while !on.load(Ordering::SeqCst) && started.elapsed() < Self::WAIT {
                    std::thread::sleep(Duration::from_millis(5));
                }
                if let Some(line) = answer {
                    return WebServer::reply(line, "X-Test: 1", b"");
                }
            }
            WebServer::serve(&remote, request)
        });
        Self { server, waits, go }
    }

    // Starts a sync and returns when its push waits at the server.
    async fn push(&self, app: &EngineApp) -> JoinHandle<SyncState> {
        let engine = app.engine.clone();
        let sync = tokio::spawn(async move {
            engine
                .sync_with(EngineApp::REPO, &StopFlag::new())
                .await
                .unwrap()
        });
        let started = Instant::now();
        while !self.waits.load(Ordering::SeqCst) {
            assert!(started.elapsed() < Self::WAIT, "no push came");
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        sync
    }

    fn let_go(&self) {
        self.go.store(true, Ordering::SeqCst);
    }
}

struct Editor;

impl Editor {
    fn path(path: &str) -> RepoPath {
        RepoPath::new(path).unwrap()
    }

    async fn save(app: &EngineApp, path: &str, text: &str) {
        let path = Self::path(path);
        let open = app.files.open(EngineApp::REPO, path.clone()).await.unwrap();
        let request = SaveRequest {
            path,
            base_version: open.version,
            edits: TextDiff::edits(&open.text, text),
        };
        let saved = app.files.save(EngineApp::REPO, request).await.unwrap();
        assert!(matches!(saved, SaveOutcome::Saved { .. }), "{saved:?}");
    }

    // All of this waits for the write lock of the repo.
    async fn works(app: &EngineApp) {
        Self::save(app, "a.md", "a\nsaved during the push\n").await;
        let (from, to) = (Self::path("old.md"), Self::path("new.md"));
        app.files.rename(EngineApp::REPO, from, to).await.unwrap();
        let gone = Self::path("gone.md");
        app.files.delete(EngineApp::REPO, gone).await.unwrap();
    }
}

const FILES: [(&str, &[u8]); 4] = [
    ("a.md", b"a\n"),
    ("b.md", b"b\n"),
    ("gone.md", b"gone\n"),
    ("old.md", b"old\n"),
];

#[tokio::test(flavor = "multi_thread")]
async fn a_save_does_not_wait_for_a_push() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &FILES);
    let app = world.app();
    app.engine.listen();
    let server = SlowServer::new(&sandbox, None);
    Waiting::remote(&world, &server.server.url());
    app.save(&world.pc.root, "first.md", "first\n").await;
    let before = app.unsent().unwrap().change;
    let sync = server.push(&app).await;

    let done = tokio::time::timeout(Duration::from_secs(5), Editor::works(&app)).await;

    assert!(done.is_ok(), "the save waited for the push");
    assert!(!sync.is_finished());
    assert_eq!(world.pc.text("a.md"), "a\nsaved during the push\n");
    app.until(|mark| mark.is_some_and(|mark| mark.change >= before + 3))
        .await;
    server.let_go();
    EngineApp::idle(&sync.await.unwrap());
    assert!(app.unsent().is_some(), "the later work lost its mark");
    world.phone.sync();
    assert_eq!(world.phone.text("first.md"), "first\n");
    assert_eq!(world.phone.text("a.md"), "a\n");

    EngineApp::idle(&app.sync().await);

    assert_eq!(app.unsent(), None);
    world.phone.sync();
    assert_eq!(
        EngineApp::texts(&world.phone.root),
        EngineApp::texts(&world.pc.root)
    );
    assert_eq!(world.phone.text("a.md"), "a\nsaved during the push\n");
    assert!(world.phone.exists("new.md") && !world.phone.exists("gone.md"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_save_during_a_refused_push_goes_with_the_next_round() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &FILES);
    let app = world.app();
    app.engine.listen();
    let server = SlowServer::new(&sandbox, None);
    Waiting::remote(&world, &server.server.url());
    app.save(&world.pc.root, "first.md", "first\n").await;
    let before = app.unsent().unwrap().change;
    let sync = server.push(&app).await;
    world.phone.write("b.md", "b from the phone\n");
    world.phone.sync();

    let done = tokio::time::timeout(Duration::from_secs(5), Editor::works(&app)).await;

    assert!(done.is_ok(), "the save waited for the push");
    app.until(|mark| mark.is_some_and(|mark| mark.change >= before + 3))
        .await;
    server.let_go();
    EngineApp::idle(&sync.await.unwrap());
    assert_eq!(app.unsent(), None);
    assert_eq!(world.pc.text("a.md"), "a\nsaved during the push\n");
    assert_eq!(world.pc.text("b.md"), "b from the phone\n");
    world.phone.sync();
    assert_eq!(
        EngineApp::texts(&world.phone.root),
        EngineApp::texts(&world.pc.root)
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn sync_that_goes_off_during_a_run_stays_off() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &FILES);
    let app = world.app();
    let server = SlowServer::new(&sandbox, Some("500 Internal Server Error"));
    Waiting::remote(&world, &server.server.url());
    world.pc.write("first.md", "first\n");
    let sync = server.push(&app).await;
    let mut repo = app.repos.get(EngineApp::REPO).await.unwrap();
    repo.settings.sync_on = false;
    app.repos
        .update(EngineApp::REPO, repo.name, repo.settings)
        .await
        .unwrap();
    let mut events = app.events.subscribe();

    server.let_go();

    assert_eq!(sync.await.unwrap(), SyncState::Off);
    assert_eq!(app.unsent(), None);
    while let Ok(event) = events.try_recv() {
        match event {
            AppEvent::SyncState(told) => assert_eq!(told.state, SyncState::Off),
            AppEvent::SyncTrouble(told) => assert_eq!(told.trouble, None),
            _ => {}
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_repo_that_goes_during_a_run_leaves_nothing() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &FILES);
    let app = world.app();
    let server = SlowServer::new(&sandbox, Some("500 Internal Server Error"));
    Waiting::remote(&world, &server.server.url());
    world.pc.write("first.md", "first\n");
    let sync = server.push(&app).await;
    app.repos.remove(EngineApp::REPO).await.unwrap();
    let mut events = app.events.subscribe();

    server.let_go();

    assert_eq!(sync.await.unwrap(), SyncState::Off);
    assert_eq!(app.unsent(), None);
    assert!(events.try_recv().is_err());
    assert_eq!(world.pc.text("first.md"), "first\n");
}

// Another device pushed after this one read the branch of the server.
#[test]
fn a_push_that_comes_second_can_be_tried_again() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &FILES);
    let server = SlowServer::new(&sandbox, None);
    Waiting::remote(&world, &server.server.url());
    world.pc.reopen();
    world.pc.write("first.md", "first\n");
    world.pc.commit();
    let (pc, phone) = (&mut world.pc, &mut world.phone);

    let pushed = std::thread::scope(|scope| {
        let push = scope.spawn(|| pc.try_push());
        let started = Instant::now();
        while !server.waits.load(Ordering::SeqCst) {
            assert!(started.elapsed() < SlowServer::WAIT, "no push came");
            std::thread::sleep(Duration::from_millis(5));
        }
        phone.write("b.md", "b from the phone\n");
        phone.sync();
        server.let_go();
        push.join().unwrap()
    });

    assert_eq!(pushed, Ok(PushResult::Rejected));
}
