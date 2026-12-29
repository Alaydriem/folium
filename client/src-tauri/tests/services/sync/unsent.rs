use std::fs;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use common::structs::{AppEvent, ChangeSource, RepoChanged, SyncState, TroubleKind};
use folium_lib::credentials::TokenStore;
use folium_lib::events::EventBus;
use folium_lib::services::sync::{HttpTransport, PlainHttp, SyncStep, Unsent};
use rustls::pki_types::{PrivateKeyDer, PrivatePkcs8KeyDer};

use super::engine_app::EngineApp;
use super::git::http::web_server::WebServer;
use super::git::sandbox::Sandbox;
use super::many::Many;
use super::mover::{Mover, OTHER};
use super::refusing::Refusing;
use super::world::World;

pub const DEAD: &str = "http://127.0.0.1:1/r.git";

// The folder in which a probe writes, and the app that hears of it.
static DURING: OnceLock<(PathBuf, EventBus)> = OnceLock::new();
// The step at which the probe saves a note.
static SAVE_AT: OnceLock<SyncStep> = OnceLock::new();
static WROTE: AtomicBool = AtomicBool::new(false);
static ROUND: AtomicUsize = AtomicUsize::new(0);

// A repo with one change that an offline sync could not send.
pub struct Waiting;

impl Waiting {
    pub async fn app(world: &World<'_>) -> EngineApp {
        let app = world.app();
        let url = world.pc.git(&["remote", "get-url", "origin"]);
        Self::remote(world, DEAD);
        world.pc.write("waits.md", "not sent\n");
        app.sync().await;
        Self::remote(world, url.trim());
        assert!(!Self::mark(&app).hold);
        app
    }

    pub fn remote(world: &World<'_>, url: &str) {
        world.pc.git(&["remote", "set-url", "origin", url]);
    }

    fn mark(app: &EngineApp) -> Unsent {
        app.unsent().expect("a mark")
    }

    async fn is_held(app: &EngineApp, row: &str) {
        let state = app.sync().await;
        let mark = Self::mark(app);
        assert!(mark.hold, "{row}: {state:?}");
        assert_eq!(mark.tries, 0, "{row}: {state:?}");
        assert!(mark.files > 0, "{row}");
    }

    async fn is_tried_again(app: &EngineApp, row: &str) {
        let state = app.sync().await;
        let mark = Self::mark(app);
        assert!(!mark.hold, "{row}: {state:?}");
        assert_eq!(mark.tries, 0, "{row}: {state:?}");
    }

    fn now_ms() -> u64 {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        now.as_millis() as u64
    }

    fn save_once(app: &EngineApp, world: &World<'_>, step: SyncStep) {
        let during = (world.pc.root.clone(), app.events.clone());
        DURING.set(during).ok().unwrap();
        SAVE_AT.set(step).unwrap();
        app.engine.set_step_probe(Self::save_here);
    }

    // Goes on only when the engine has heard of the save. It needs a second thread for that.
    fn save_here(step: SyncStep) {
        if SAVE_AT.get() != Some(&step) || WROTE.swap(true, Ordering::SeqCst) {
            return;
        }
        let (root, events) = DURING.get().expect("the folder");
        let mark = root.with_file_name("app").join("sync/test.unsent.json");
        let before = fs::read(&mark).ok();
        fs::write(root.join("late.md"), "late\n").unwrap();
        EngineApp::tell_saved(events, "late.md");
        let started = Instant::now();
        while fs::read(&mark).ok() == before {
            assert!(started.elapsed() < Duration::from_secs(5), "no new mark");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    // The remote changed ten notes, and each merge finds one more of them changed since the scan.
    fn change_when_fetched(step: SyncStep) {
        if step == SyncStep::Fetched {
            let (root, _) = DURING.get().expect("the folder");
            let round = ROUND.fetch_add(1, Ordering::SeqCst);
            fs::write(root.join(format!("n{round}.md")), "pc\n").unwrap();
        }
    }

    // A server whose certificate nobody signed.
    pub fn untrusted() -> u16 {
        let made = rcgen::generate_simple_self_signed(vec!["127.0.0.1".to_string()]).unwrap();
        let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(made.signing_key.serialize_der()));
        #[allow(deprecated)]
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let config = rustls::ServerConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(vec![made.cert.der().clone()], key)
            .unwrap();
        let config = Arc::new(config);
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut session = rustls::ServerConnection::new(config.clone()).unwrap();
                while session.is_handshaking() && session.complete_io(&mut stream).is_ok() {}
            }
        });
        port
    }
}

#[tokio::test]
async fn a_save_sets_the_mark_and_a_push_clears_it() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    app.started().await;
    assert_eq!(app.unsent(), None);

    app.save(&world.pc.root, "a.md", "changed\n").await;
    assert!(app.unsent().is_some());
    EngineApp::idle(&app.sync().await);

    assert_eq!(app.unsent(), None);
    assert!(world.remote_tip().starts_with(&world.head()));
}

#[tokio::test]
async fn the_mark_lives_past_a_restart() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let mark = app.unsent();
    drop(app);

    assert!(mark.is_some());
    assert_eq!(EngineApp::open(&world.data).unsent(), mark);
}

#[tokio::test]
async fn an_offline_sync_keeps_the_mark() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    Waiting::remote(&world, DEAD);
    app.started().await;
    app.save(&world.pc.root, "a.md", "1\n").await;
    let first = Waiting::mark(&app).since_ms;
    tokio::time::sleep(Duration::from_millis(20)).await;
    app.save(&world.pc.root, "b.md", "2\n").await;
    app.sync().await;
    app.save(&world.pc.root, "c.md", "3\n").await;

    let state = app.sync().await;

    assert!(matches!(state, SyncState::Offline { .. }), "{state:?}");
    let mark = Waiting::mark(&app);
    assert_eq!((mark.files, mark.since_ms), (3, first));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_save_during_a_sync_keeps_the_mark() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    app.started().await;
    app.save(&world.pc.root, "a.md", "early\n").await;
    tokio::time::sleep(Duration::from_millis(20)).await;
    Waiting::save_once(&app, &world, SyncStep::Fetched);
    let scanned = Waiting::now_ms();

    app.sync().await;

    assert!(Waiting::mark(&app).since_ms >= scanned);
    app.sync().await;
    assert_eq!(app.unsent(), None);
    world.phone.sync();
    assert_eq!(world.phone.text("late.md"), "late\n");
}

#[tokio::test]
async fn a_repo_with_sync_off_or_no_remote_has_no_mark() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = EngineApp::new(&world.data, &world.pc.root, |s| s.sync_on = false);
    app.engine.start().await;
    EngineApp::tell_saved(&app.events, "a.md");
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(app.unsent(), None);
    drop(app);

    // Sync that goes off takes the mark along.
    let app = Waiting::app(&world).await;
    app.engine.start().await;
    Waiting::remote(&world, DEAD);
    let repo = app.repos.get(EngineApp::REPO).await.unwrap();
    let mut settings = repo.settings.clone();
    settings.sync_on = false;
    app.repos
        .update(EngineApp::REPO, repo.name, settings)
        .await
        .unwrap();
    app.until(|mark| mark.is_none()).await;
    drop(app);

    world.pc.git(&["remote", "remove", "origin"]);
    let app = world.app();
    app.started().await;
    EngineApp::tell_saved(&app.events, "a.md");
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(app.unsent(), None);

    // Also when its commit has to wait.
    let home = sandbox.path().join("home/.gitconfig");
    fs::write(&home, "[core]\n\tautocrlf = false\n").unwrap();
    world.pc.write("more.md", "more\n");
    let state = app.sync().await;
    assert!(matches!(state, SyncState::NeedsYou { .. }), "{state:?}");
    assert_eq!(app.unsent(), None);
}

#[tokio::test]
async fn a_mark_with_nothing_to_send_goes_away_offline_too() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    app.started().await;
    app.save(&world.pc.root, "a.md", "a\n").await;
    Waiting::remote(&world, DEAD);

    let state = app.sync().await;

    assert!(matches!(state, SyncState::Offline { .. }), "{state:?}");
    assert_eq!(app.unsent(), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_after_an_empty_scan_keeps_the_mark() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    app.started().await;
    app.save(&world.pc.root, "a.md", "a\n").await;
    Waiting::remote(&world, DEAD);
    Waiting::save_once(&app, &world, SyncStep::Committed);

    app.sync().await;

    assert!(!Waiting::mark(&app).hold);
}

#[tokio::test]
async fn lost_events_mark_each_repo_with_sync_on() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    app.started().await;

    // Nothing here waits, so the engine reads none of these before the queue is full.
    EngineApp::tell_saved(&app.events, "a.md");
    for _ in 0..10_000 {
        app.events.publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: EngineApp::REPO.to_string(),
            paths: Vec::new(),
            source: ChangeSource::Sync,
        }));
    }

    app.until(|mark| mark.is_some()).await;
}

#[tokio::test]
async fn a_damaged_mark_counts_as_unsent() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    fs::create_dir_all(world.data.join("sync")).unwrap();
    fs::write(world.data.join("sync/test.unsent.json"), "{").unwrap();

    let mark = Waiting::mark(&app);
    assert!(!mark.hold);
    assert!(Waiting::now_ms() - mark.since_ms < 60_000);

    EngineApp::idle(&app.sync().await);
    assert_eq!(app.unsent(), None);
}

#[tokio::test]
async fn the_retry_table_offline_and_busy_are_tried_again() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;

    Waiting::remote(&world, DEAD);
    Waiting::is_tried_again(&app, "offline").await;
    let busy = WebServer::status("503 Service Unavailable");
    Waiting::remote(&world, &busy.url());
    Waiting::is_tried_again(&app, "server error").await;
    assert!(matches!(app.state().await, SyncState::Offline { .. }));
    fs::write(world.pc.root.join(".git/index.lock"), "").unwrap();
    Waiting::is_tried_again(&app, "busy").await;
    // It ended before it read the files, so it knows no new number.
    assert_eq!(Waiting::mark(&app).files, 1);
}

#[tokio::test]
async fn the_retry_table_a_refused_push_is_tried_again() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    OTHER
        .set((world.phone.root.clone(), sandbox.path().join("home")))
        .unwrap();
    app.engine.set_step_probe(Mover::move_remote);

    Waiting::is_tried_again(&app, "refused push").await;
    assert!(matches!(app.state().await, SyncState::Failed { .. }));
}

#[tokio::test]
async fn the_retry_table_files_that_change_are_tried_again() {
    let sandbox = Sandbox::new(false);
    let names: Vec<String> = (0..10).map(|i| format!("n{i}.md")).collect();
    let files: Vec<(&str, &[u8])> = names.iter().map(|n| (n.as_str(), &b"old\n"[..])).collect();
    let mut world = World::new(&sandbox, &files);
    let app = Waiting::app(&world).await;
    for name in &names {
        world.phone.write(name, "phone\n");
    }
    world.phone.sync();
    DURING
        .set((world.pc.root.clone(), app.events.clone()))
        .ok()
        .unwrap();
    app.engine.set_step_probe(Waiting::change_when_fetched);

    Waiting::is_tried_again(&app, "changing files").await;
    let state = app.state().await;
    assert!(
        matches!(&state, SyncState::Failed { message, .. } if message.contains("kept changing")),
        "{state:?}"
    );
}

#[tokio::test]
async fn the_retry_table_the_person_must_act() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let url = sandbox.remote_url();

    Waiting::remote(
        &world,
        &format!("http://127.0.0.1:{}/r.git", Refusing::start()),
    );
    app.repos
        .set_token(EngineApp::REPO, Some("made-up".to_string()))
        .await
        .unwrap();
    Waiting::is_held(&app, "token").await;

    Waiting::remote(&world, DEAD);
    Waiting::is_tried_again(&app, "offline after a token").await;

    Waiting::remote(&world, &WebServer::status("404 Not Found").url());
    Waiting::is_held(&app, "wrong address").await;

    Waiting::remote(&world, &url);
    world.pc.git(&["checkout", "-q", "-b", "draft"]);
    Waiting::is_held(&app, "another branch").await;
    world.pc.git(&["checkout", "-q", "main"]);

    let home = sandbox.path().join("home/.gitconfig");
    let config = fs::read(&home).unwrap();
    fs::write(&home, "[core]\n\tautocrlf = false\n").unwrap();
    world.pc.write("more.md", "more\n");
    Waiting::is_held(&app, "author").await;
    fs::write(&home, config).unwrap();

    world.pc.git(&["config", "core.sparseCheckout", "true"]);
    Waiting::is_held(&app, "sparse checkout").await;
    world.pc.git(&["config", "core.sparseCheckout", "false"]);

    EngineApp::idle(&app.sync().await);
    assert_eq!(app.unsent(), None);
}

#[tokio::test]
async fn the_retry_table_a_deletion_question_waits_for_the_person() {
    let sandbox = Sandbox::new(false);
    let world = Many::world(&sandbox);
    let app = Waiting::app(&world).await;
    for name in &Many::names()[..20] {
        world.pc.remove(name);
    }

    Waiting::is_held(&app, "deletion question").await;
    assert_eq!(Waiting::mark(&app).files, 21);
}

#[tokio::test]
async fn the_retry_table_a_missing_folder_waits_for_the_person() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    // A clone that no open handle holds, so its folder can move.
    sandbox.git(
        sandbox.path(),
        &["clone", "-q", &sandbox.remote_url(), "disk"],
    );
    let root = sandbox.path().join("disk");
    let app = EngineApp::new(&world.data, &root, |_| {});
    sandbox.git(&root, &["remote", "set-url", "origin", DEAD]);
    fs::write(root.join("waits.md"), "not sent\n").unwrap();
    app.sync().await;
    fs::rename(&root, sandbox.path().join("away")).unwrap();

    Waiting::is_held(&app, "missing folder").await;
}

#[tokio::test]
async fn the_retry_table_no_common_history_waits_for_the_person() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let base = sandbox.path();
    sandbox.git(base, &["init", "--bare", "-q", "other.git"]);
    sandbox.git(base, &["clone", "-q", "other.git", "other"]);
    let other = base.join("other");
    fs::write(other.join("z.md"), "z\n").unwrap();
    sandbox.git(&other, &["add", "-A"]);
    sandbox.git(&other, &["commit", "-q", "-m", "other"]);
    sandbox.git(&other, &["push", "-q", "origin", "HEAD"]);
    let url = base.join("other.git").to_string_lossy().replace('\\', "/");

    Waiting::remote(&world, &url);

    Waiting::is_held(&app, "no common history").await;
}

#[tokio::test]
async fn the_retry_table_a_filter_waits_for_the_person() {
    let sandbox = Sandbox::new(false);
    let world = World::new(
        &sandbox,
        &[
            (".gitattributes", b"*.bin filter=lfs\n"),
            ("big.bin", b"one\n"),
        ],
    );
    let app = Waiting::app(&world).await;
    world.phone.write("big.bin", "two\n");
    world.phone.git(&["commit", "-q", "-a", "-m", "big"]);
    world.phone.git(&["push", "-q"]);

    Waiting::is_held(&app, "filter").await;
}

// Over the web client of the phones.
#[tokio::test]
async fn the_retry_table_a_certificate_waits_for_the_person() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    HttpTransport::install(PlainHttp::ThisDevice).unwrap();
    let app = Waiting::app(&world).await;
    let url = format!("https://127.0.0.1:{}/r.git", Waiting::untrusted());

    Waiting::remote(&world, &url);

    Waiting::is_held(&app, "certificate").await;
    let state = app.state().await;
    assert!(
        matches!(&state, SyncState::Failed { message, .. } if message.contains("certificate")),
        "{state:?}"
    );
}

#[tokio::test]
async fn the_retry_table_any_other_error_is_held_after_five_tries() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let nothing = sandbox.path().join("none");
    Waiting::remote(&world, &nothing.to_string_lossy().replace('\\', "/"));

    for tries in 1..=6 {
        let state = app.sync().await;
        let mark = Waiting::mark(&app);
        assert_eq!(
            (mark.tries, mark.hold),
            (tries, tries >= 5),
            "{tries}: {state:?}"
        );
    }
}

#[tokio::test]
async fn the_retry_table_a_conflict_that_was_kept_leaves_no_mark() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\nb\n")]);
    let app = Waiting::app(&world).await;
    world.phone.write("a.md", "a\nphone\n");
    world.phone.sync();
    world.pc.write("a.md", "a\npc\n");

    let state = app.sync().await;

    assert!(matches!(state, SyncState::NeedsYou { .. }), "{state:?}");
    assert_eq!(app.unsent(), None);
}

#[tokio::test]
async fn a_start_sets_the_tries_back() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let nothing = sandbox.path().join("none");
    Waiting::remote(&world, &nothing.to_string_lossy().replace('\\', "/"));
    for _ in 0..5 {
        app.sync().await;
    }
    assert!(Waiting::mark(&app).hold);
    drop(app);

    let app = EngineApp::open(&world.data);
    app.engine.start().await;

    let mark = Waiting::mark(&app);
    assert!(!mark.hold && mark.tries <= 1, "{mark:?}");
}

#[tokio::test]
async fn a_return_gives_one_more_try_and_the_bar_stays() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let nothing = sandbox.path().join("none");
    let nothing = nothing.to_string_lossy().replace('\\', "/");
    Waiting::remote(&world, &nothing);
    for _ in 0..5 {
        app.sync().await;
    }
    assert!(Waiting::mark(&app).hold);

    app.engine.came_back();

    let trouble = app.engine.trouble(EngineApp::REPO).await.unwrap();
    assert_eq!(trouble.map(|t| t.kind), Some(TroubleKind::Tries));
    assert!(!Waiting::mark(&app).hold);
    // Offline says nothing about the fault, so the try is still there.
    Waiting::remote(&world, DEAD);
    app.sync().await;
    assert!(!Waiting::mark(&app).hold);
    Waiting::remote(&world, &nothing);
    app.sync().await;
    assert!(Waiting::mark(&app).hold);
    Waiting::remote(&world, DEAD);
    app.sync().await;
    assert!(Waiting::mark(&app).hold);
}

#[tokio::test]
async fn a_start_by_the_system_gives_no_new_tries() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let nothing = sandbox.path().join("none");
    Waiting::remote(&world, &nothing.to_string_lossy().replace('\\', "/"));
    for _ in 0..5 {
        app.sync().await;
    }
    drop(app);

    let app = EngineApp::open(&world.data);
    app.engine.leave();
    app.engine.start().await;

    let mark = Waiting::mark(&app);
    assert!(mark.hold && mark.tries >= 5, "{mark:?}");
}

#[tokio::test]
async fn a_save_before_the_start_gets_its_mark_and_no_sync() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    let tip = world.remote_tip();
    app.engine.listen();

    app.save(&world.pc.root, "early.md", "early\n").await;
    app.engine.leave();

    assert!(app.time_calls().contains(&"queue_retry".to_string()));
    let repo = app.repos.get(EngineApp::REPO).await.unwrap();
    app.repos
        .update(EngineApp::REPO, repo.name, repo.settings)
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(world.remote_tip(), tip);
    assert_eq!(
        app.state().await,
        SyncState::Idle {
            at_ms: None,
            local: false
        }
    );

    app.started().await;
    app.until(|mark| mark.is_none()).await;
    assert_ne!(world.remote_tip(), tip);
}

#[tokio::test]
async fn a_token_that_cannot_be_read_is_not_a_refused_token() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    drop(Waiting::app(&world).await);
    let app = EngineApp::open_with(&world.data, TokenStore::locked());
    Waiting::remote(
        &world,
        &format!("http://127.0.0.1:{}/r.git", Refusing::start()),
    );

    Waiting::is_tried_again(&app, "unread token").await;

    assert_eq!(
        app.state().await,
        SyncState::Failed {
            message: "Folium could not read the token of this notebook. Unlock the device, then \
                      press Sync now."
                .to_string(),
            needs_token: false,
        }
    );
}
