use std::fs;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use common::request::{AddRepo, ConnectSync};
use common::structs::sync::setup::{SetupFailure, SetupOutcome, SetupPhase, SetupProgress};
use common::structs::{AppEvent, SyncState};
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::host::{MemoryHost, SyncHostType};
use folium_lib::services::sync::{HttpTransport, PlainHttp};
use tokio::sync::broadcast::Receiver;
use tokio::task::JoinHandle;

use super::git::http::web_request::WebRequest;
use super::git::http::web_server::WebServer;
use super::git::sandbox::Sandbox;

const TOKEN: &str = "s3cret-Token-value";
// Base64 of "git:s3cret-Token-value".
const LOGIN: &str = "Basic Z2l0OnMzY3JldC1Ub2tlbi12YWx1ZQ==";
const WAIT: Duration = Duration::from_secs(5);

// The app of one device with one new notebook, and an empty repository at a server.
struct Device {
    sandbox: Sandbox,
    core: SyncCore,
    id: String,
    root: PathBuf,
}

impl Device {
    async fn new() -> Self {
        Self::on(SyncHostType::None).await
    }

    async fn on(host: SyncHostType) -> Self {
        Self::with(host, TokenStore::memory()).await
    }

    async fn with(host: SyncHostType, tokens: TokenStore) -> Self {
        let sandbox = Sandbox::new(false);
        let paths = AppPaths::new(sandbox.path().join("data"), sandbox.path().join("cache"));
        let core = SyncCore::new(paths, Arc::new(tokens), Arc::new(host));
        let mut settings = core.repos.app_settings().await.expect("settings");
        settings.author_name = Some("Tester".to_string());
        settings.author_email = Some("tester@example.invalid".to_string());
        core.repos.set_app_settings(settings).await.expect("save");
        let repo = core
            .repos
            .add(AddRepo::New {
                root: None,
                name: Some("Garden".to_string()),
                dye: None,
                icon: None,
            })
            .await
            .expect("notebook");
        Self {
            sandbox,
            id: repo.id,
            root: PathBuf::from(repo.root),
            core,
        }
    }

    // A note with a version of its own.
    async fn note(&self, name: &str) {
        fs::write(self.root.join(name), format!("{name}\n")).expect("note");
        self.sync().await;
    }

    async fn sync(&self) -> SyncState {
        self.core.sync.sync_now(&self.id).await.expect("sync")
    }

    fn request(&self, url: &str, token: Option<&str>) -> ConnectSync {
        ConnectSync {
            repo_id: self.id.clone(),
            address: url.to_string(),
            token: token.map(str::to_string),
        }
    }

    async fn connect(&self, url: &str, token: Option<&str>) -> SetupOutcome {
        self.core
            .sync
            .connect(self.request(url, token))
            .await
            .expect("connect")
    }

    fn connecting(&self, url: &str) -> JoinHandle<SetupOutcome> {
        let engine = self.core.sync.clone();
        let request = self.request(url, Some(TOKEN));
        tokio::spawn(async move { engine.connect(request).await.expect("connect") })
    }

    fn config(&self) -> String {
        fs::read_to_string(self.root.join(".git/config")).expect("config")
    }

    fn token(&self) -> Option<String> {
        self.core.tokens.get(&self.id).expect("token")
    }

    async fn address(&self) -> Option<String> {
        self.core.repos.address(&self.id).await.expect("address")
    }

    // What a fault must leave: no address, no token, and the notebook as it was.
    async fn assert_local(&self, config: &str) {
        assert_eq!(self.address().await, None);
        assert_eq!(self.token(), None);
        assert_eq!(self.config(), config);
        let repo = self.core.repos.get(&self.id).await.expect("repo");
        assert!(repo.settings.sync_on);
        assert_eq!(repo.settings.sync_branch.as_deref(), Some("main"));
        let state = self.core.sync.state(&self.id).await.expect("state");
        assert!(
            matches!(state, SyncState::Idle { local: true, .. }),
            "{state:?}"
        );
        assert_eq!(self.core.sync.unsent(&self.id), None);
    }

    // The files of the branch at the server, or nothing before the first push.
    fn served(&self) -> Vec<String> {
        let remote = self.sandbox.remote();
        let branches = self
            .sandbox
            .git(&remote, &["for-each-ref", "refs/heads/main"]);
        if branches.is_empty() {
            return Vec::new();
        }
        self.sandbox
            .git(&remote, &["ls-tree", "-r", "--name-only", "main"])
            .lines()
            .map(str::to_string)
            .collect()
    }

    fn versions(&self) -> usize {
        let remote = self.sandbox.remote();
        let log = self.sandbox.git(&remote, &["rev-list", "main"]);
        log.lines().count()
    }

    fn server(&self) -> WebServer {
        WebServer::git(self.sandbox.remote(), Some(LOGIN))
    }

    // A server that answers as `answer` says, and as git where it says nothing.
    fn server_that(
        &self,
        answer: impl Fn(&WebRequest) -> Option<Vec<u8>> + Send + 'static,
    ) -> WebServer {
        let remote = self.sandbox.remote();
        WebServer::answering(move |request| {
            if request.login.as_deref() != Some(LOGIN) {
                let asks = "WWW-Authenticate: Basic realm=\"t\"";
                return WebServer::reply("401 Unauthorized", asks, b"");
            }
            answer(request).unwrap_or_else(|| WebServer::serve(&remote, request))
        })
    }

    async fn until(wanted: impl Fn() -> bool) {
        let started = Instant::now();
        while !wanted() {
            assert!(started.elapsed() < WAIT, "it never came");
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    }
}

// Holds the first upload of a push until it is let go.
#[derive(Clone, Default)]
struct Held {
    waits: Arc<AtomicBool>,
    go: Arc<AtomicBool>,
}

impl Held {
    fn server(&self, device: &Device) -> WebServer {
        let held = self.clone();
        device.server_that(move |request| {
            let upload = request.method == "POST" && request.target.ends_with("git-receive-pack");
            if upload && !held.waits.swap(true, Ordering::SeqCst) {
                let started = Instant::now();
                while !held.go.load(Ordering::SeqCst) && started.elapsed() < WAIT {
                    std::thread::sleep(Duration::from_millis(5));
                }
            }
            None
        })
    }

    async fn reached(&self) {
        Device::until(|| self.waits.load(Ordering::SeqCst)).await;
    }

    fn let_go(&self) {
        self.go.store(true, Ordering::SeqCst);
    }
}

struct Heard;

impl Heard {
    fn all(events: &mut Receiver<AppEvent>) -> Vec<AppEvent> {
        std::iter::from_fn(|| events.try_recv().ok()).collect()
    }

    fn progress(events: &[AppEvent]) -> Vec<SetupProgress> {
        events
            .iter()
            .filter_map(|event| match event {
                AppEvent::SyncSetup(progress) => Some(progress.clone()),
                _ => None,
            })
            .collect()
    }
}

struct Failed;

impl Failed {
    fn with(failure: SetupFailure) -> SetupOutcome {
        SetupOutcome::Failed { failure }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn connect_sends_the_notebook() {
    let device = Device::new().await;
    device.note("a.md").await;
    device.note("b.md").await;
    let server = device.server();
    let mut events = device.core.events.subscribe();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(outcome, SetupOutcome::Done);
    assert_eq!(device.served(), ["a.md", "b.md"]);
    assert_eq!(device.versions(), 2);
    assert_eq!(device.token().as_deref(), Some(TOKEN));
    assert_eq!(device.address().await, Some(server.url()));
    let heard = Heard::progress(&Heard::all(&mut events));
    let phases: Vec<SetupPhase> = heard.iter().map(|progress| progress.phase).collect();
    for phase in [
        SetupPhase::Reaching,
        SetupPhase::Accepted,
        SetupPhase::Sending,
    ] {
        assert!(phases.contains(&phase), "{heard:?}");
    }
    assert!(phases.is_sorted(), "{heard:?}");
    assert!(heard.iter().all(|progress| progress.repo_id == device.id));
    let last = heard.last().expect("progress");
    assert!(last.total > 0 && last.done == last.total, "{heard:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_token_saves_nothing() {
    let device = Device::new().await;
    device.note("a.md").await;
    let server = device.server();
    let config = device.config();

    let wrong = device.connect(&server.url(), Some("made-up-wrong")).await;
    let none = device.connect(&server.url(), None).await;

    assert_eq!(wrong, Failed::with(SetupFailure::Token { missing: false }));
    assert_eq!(none, Failed::with(SetupFailure::Token { missing: true }));
    device.assert_local(&config).await;
    assert!(device.served().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_that_is_gone_saves_nothing() {
    let device = Device::new().await;
    device.note("a.md").await;
    let port = TcpListener::bind("127.0.0.1:0")
        .and_then(|listener| listener.local_addr())
        .expect("port")
        .port();
    let config = device.config();

    let url = format!("http://127.0.0.1:{port}/repo.git");
    let outcome = device.connect(&url, Some(TOKEN)).await;

    let host = "127.0.0.1".to_string();
    assert_eq!(outcome, Failed::with(SetupFailure::Unreachable { host }));
    device.assert_local(&config).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn other_notes_at_the_address_save_nothing() {
    let device = Device::new().await;
    device.note("a.md").await;
    device.sandbox.seed(&[("theirs.md", b"theirs\n")]);
    let server = device.server();
    let config = device.config();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(outcome, Failed::with(SetupFailure::Occupied));
    device.assert_local(&config).await;
    assert_eq!(device.served(), ["theirs.md"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_address_with_no_repository_saves_nothing() {
    let device = Device::new().await;
    let server = WebServer::status("404 Not Found");
    let config = device.config();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(outcome, Failed::with(SetupFailure::NoRepository));
    device.assert_local(&config).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_address_with_a_login_is_refused_and_not_repeated() {
    let device = Device::new().await;
    let server = device.server();
    let host = server.url().replace("http://", "");
    let config = device.config();

    let url = format!("http://someone:made-up-token@{host}");
    let outcome = device.connect(&url, Some(TOKEN)).await;

    let SetupOutcome::Failed {
        failure: SetupFailure::Address { message },
    } = outcome
    else {
        panic!("{outcome:?}");
    };
    for secret in ["someone", "made-up-token", "127.0.0.1"] {
        assert!(!message.contains(secret), "{message}");
    }
    assert!(server.seen().is_empty());
    device.assert_local(&config).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_phone_asks_for_a_web_address() {
    let device = Device::on(SyncHostType::Memory(MemoryHost::new())).await;
    let config = device.config();

    let outcome = device
        .connect("git@git.example.com:sample/garden.git", None)
        .await;
    let bare = device
        .connect("git.example.com/sample/garden.git", None)
        .await;
    assert_eq!(bare, outcome);

    assert!(
        matches!(
            outcome,
            SetupOutcome::Failed {
                failure: SetupFailure::Address { .. }
            }
        ),
        "{outcome:?}"
    );
    device.assert_local(&config).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_that_may_not_write() {
    // A server says no at the question of the push, or only at the upload.
    for whole in [true, false] {
        let device = Device::new().await;
        device.note("a.md").await;
        let server = device.server_that(move |request| {
            let push = request.target.contains("git-receive-pack");
            (push && (whole || request.method == "POST"))
                .then(|| WebServer::reply("403 Forbidden", "X-Test: 1", b""))
        });
        let config = device.config();

        let outcome = device.connect(&server.url(), Some(TOKEN)).await;

        assert_eq!(
            outcome,
            Failed::with(SetupFailure::Token { missing: false }),
            "whole: {whole}"
        );
        device.assert_local(&config).await;
        assert!(device.served().is_empty());
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_usual_sync_says_that_the_token_was_refused_for_a_push() {
    let device = Device::new().await;
    device.note("a.md").await;
    let forbid = Arc::new(AtomicBool::new(false));
    let now = forbid.clone();
    let server = device.server_that(move |request| {
        let push = request.target.contains("git-receive-pack");
        (push && now.load(Ordering::SeqCst))
            .then(|| WebServer::reply("403 Forbidden", "X-Test: 1", b""))
    });
    assert_eq!(
        device.connect(&server.url(), Some(TOKEN)).await,
        SetupOutcome::Done
    );
    forbid.store(true, Ordering::SeqCst);
    fs::write(device.root.join("b.md"), "b\n").expect("note");

    let state = device.sync().await;

    assert!(
        matches!(
            state,
            SyncState::Failed {
                needs_token: true,
                ..
            }
        ),
        "{state:?}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_empty_notebook_connects() {
    let device = Device::new().await;
    let server = device.server();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(outcome, SetupOutcome::Done);
    assert_eq!(device.address().await, Some(server.url()));
    device.note("first.md").await;
    assert_eq!(device.served(), ["first.md"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_cut_off_connection_goes_on() {
    let device = Device::new().await;
    device.note("a.md").await;
    let remote = device.sandbox.remote_url();
    device
        .sandbox
        .git(&device.root, &["push", "-q", &remote, "main"]);
    device.note("b.md").await;
    let server = device.server();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(outcome, SetupOutcome::Done);
    assert_eq!(device.served(), ["a.md", "b.md"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn cancel_takes_it_back() {
    let device = Device::new().await;
    device.note("a.md").await;
    let held = Held::default();
    let server = held.server(&device);
    let config = device.config();
    let running = device.connecting(&server.url());
    held.reached().await;

    device.core.sync.cancel_connect(&device.id);
    let outcome = running.await.expect("task");

    assert_eq!(outcome, SetupOutcome::Stopped);
    device.assert_local(&config).await;

    // The server still takes what it has, and the next try finds its own versions there.
    held.let_go();
    Device::until(|| !device.served().is_empty()).await;
    let again = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(again, SetupOutcome::Done);
}

#[tokio::test(flavor = "multi_thread")]
async fn cancel_while_the_server_is_asked_saves_nothing() {
    let device = Device::new().await;
    let asked = Arc::new(AtomicBool::new(false));
    let here = asked.clone();
    let server = WebServer::answering(move |_| {
        here.store(true, Ordering::SeqCst);
        std::thread::sleep(Duration::from_secs(3));
        WebServer::reply("404 Not Found", "X-Test: 1", b"")
    });
    let config = device.config();
    let running = device.connecting(&server.url());
    Device::until(|| asked.load(Ordering::SeqCst)).await;

    let started = Instant::now();
    device.core.sync.cancel_connect(&device.id);

    assert_eq!(running.await.expect("task"), SetupOutcome::Stopped);
    assert!(started.elapsed() < Duration::from_secs(1));
    device.assert_local(&config).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_lost_connection_sends_later() {
    let device = Device::new().await;
    device.note("a.md").await;
    let (answered, back) = (
        Arc::new(AtomicBool::new(false)),
        Arc::new(AtomicBool::new(false)),
    );
    let (first, again) = (answered.clone(), back.clone());
    // The first question is answered, and then the line is dead.
    let server = device.server_that(move |_| {
        let dead = first.swap(true, Ordering::SeqCst) && !again.load(Ordering::SeqCst);
        dead.then(Vec::new)
    });

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(outcome, SetupOutcome::SendsLater);
    assert_eq!(device.address().await, Some(server.url()));
    assert_eq!(device.token().as_deref(), Some(TOKEN));
    assert!(device.core.sync.unsent(&device.id).is_some());
    assert!(device.served().is_empty());
    back.store(true, Ordering::SeqCst);
    device.sync().await;
    assert_eq!(device.served(), ["a.md"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn closing_while_it_sends_keeps_the_address_and_the_token() {
    let device = Device::new().await;
    device.note("a.md").await;
    let held = Held::default();
    let server = held.server(&device);
    let running = device.connecting(&server.url());
    held.reached().await;

    device.core.sync.stop().await;
    let outcome = running.await.expect("task");
    held.let_go();

    assert_eq!(outcome, SetupOutcome::SendsLater);
    assert_eq!(device.address().await, Some(server.url()));
    assert_eq!(device.token().as_deref(), Some(TOKEN));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_second_connect_and_a_connected_notebook_are_refused() {
    let device = Device::new().await;
    device.note("a.md").await;
    let held = Held::default();
    let server = held.server(&device);
    let running = device.connecting(&server.url());
    held.reached().await;

    let second = device
        .core
        .sync
        .connect(device.request(&server.url(), Some(TOKEN)))
        .await;
    held.let_go();
    assert_eq!(running.await.expect("task"), SetupOutcome::Done);
    let third = device
        .core
        .sync
        .connect(device.request(&server.url(), Some(TOKEN)))
        .await;

    assert!(second.expect_err("second").to_string().contains("already"));
    assert!(third.expect_err("third").to_string().contains("address"));
    assert_eq!(device.token().as_deref(), Some(TOKEN));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_that_does_not_sync_asks_no_server() {
    let device = Device::new().await;
    let server = device.server();
    let mut settings = device.core.repos.app_settings().await.expect("settings");
    settings.sync_paused = true;
    device
        .core
        .repos
        .set_app_settings(settings)
        .await
        .expect("save");
    let config = device.config();

    let refused = device
        .core
        .sync
        .connect(device.request(&server.url(), Some(TOKEN)))
        .await;

    assert!(refused.is_err(), "{refused:?}");
    assert!(server.seen().is_empty());
    assert_eq!(device.token(), None);
    assert_eq!(device.config(), config);
}

#[tokio::test(flavor = "multi_thread")]
async fn no_word_holds_the_token() {
    let device = Device::new().await;
    device.note("a.md").await;
    let forbidden = device.server_that(|request| {
        request
            .target
            .contains("git-receive-pack")
            .then(|| WebServer::reply("403 Forbidden", "X-Test: 1", b""))
    });
    let server = device.server();
    let mut events = device.core.events.subscribe();

    let mut said = vec![format!(
        "{:?}",
        device.request(&forbidden.url(), Some(TOKEN))
    )];
    said.push(format!(
        "{:?}",
        device.connect(&forbidden.url(), Some(TOKEN)).await
    ));
    said.push(format!(
        "{:?}",
        device.connect(&server.url(), Some(TOKEN)).await
    ));
    said.push(format!("{:?}", Heard::all(&mut events)));

    for text in &said {
        for secret in [TOKEN, "Z2l0OnMz"] {
            assert!(!text.contains(secret), "{text}");
        }
    }
    assert!(said[2].contains("Done"), "{said:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_notebook_that_cannot_sync_as_it_is_saves_nothing() {
    let device = Device::new().await;
    device.note("a.md").await;
    device
        .sandbox
        .git(&device.root, &["checkout", "-q", "-b", "other"]);
    let server = device.server();
    let config = device.config();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert!(
        matches!(
            outcome,
            SetupOutcome::Failed {
                failure: SetupFailure::Other { .. }
            }
        ),
        "{outcome:?}"
    );
    assert_eq!(device.address().await, None);
    assert_eq!(device.token(), None);
    assert_eq!(device.config(), config);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_notebook_with_sync_off_gets_it_back_off() {
    let device = Device::new().await;
    device.note("a.md").await;
    let mut repo = device.core.repos.get(&device.id).await.expect("repo");
    repo.settings.sync_on = false;
    device
        .core
        .repos
        .update(&device.id, repo.name, repo.settings)
        .await
        .expect("off");
    let server = device.server_that(|request| {
        request
            .target
            .contains("git-receive-pack")
            .then(|| WebServer::reply("403 Forbidden", "X-Test: 1", b""))
    });

    device.connect(&server.url(), Some(TOKEN)).await;

    let repo = device.core.repos.get(&device.id).await.expect("repo");
    assert!(!repo.settings.sync_on);
    assert_eq!(device.address().await, None);
    assert_eq!(device.token(), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_address_without_a_scheme_is_asked_for_one() {
    let device = Device::new().await;
    device.note("a.md").await;
    let config = device.config();

    let outcome = device
        .connect("git.example.com/sample/garden.git", Some(TOKEN))
        .await;

    let message = "Use an address that starts with https://, ssh:// or git@.".to_string();
    assert_eq!(outcome, Failed::with(SetupFailure::Address { message }));
    device.assert_local(&config).await;
    // A folder that is there is an address as well.
    let folder = device.sandbox.remote_url();
    assert_eq!(device.connect(&folder, None).await, SetupOutcome::Done);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_is_not_taken_for_an_address_that_would_send_it_in_the_clear() {
    let device = Device::new().await;
    let config = device.config();

    let outcome = device
        .connect("http://git.example.com/sample/garden.git", Some(TOKEN))
        .await;

    let message =
        "Folium sends an access token only to an address that starts with https://.".to_string();
    assert_eq!(outcome, Failed::with(SetupFailure::Address { message }));
    device.assert_local(&config).await;
}

// The helper holds a login that may write. The setup is about the typed token alone.
#[cfg(windows)]
#[tokio::test(flavor = "multi_thread")]
async fn a_setup_asks_no_credential_helper() {
    // Base64 of "other:writer".
    const HELPED: &str = "Basic b3RoZXI6d3JpdGVy";
    let device = Device::new().await;
    device.note("a.md").await;
    let helper = device.sandbox.path().join("helper.cmd");
    fs::write(
        &helper,
        "@echo off\r\necho username=other\r\necho password=writer\r\n",
    )
    .expect("helper");
    let file = device.sandbox.path().join("home/.gitconfig");
    let mut text = fs::read_to_string(&file).expect("config");
    let helper = helper.to_string_lossy().replace('\\', "/");
    text.push_str(&format!("[credential]\n\thelper = {helper}\n"));
    fs::write(&file, text).expect("config");
    let remote = device.sandbox.remote();
    let server = WebServer::answering(move |request| {
        let push = request.target.contains("git-receive-pack");
        let wanted = if push { HELPED } else { LOGIN };
        if request.login.as_deref() != Some(wanted) {
            let asks = "WWW-Authenticate: Basic realm=\"t\"";
            return WebServer::reply("401 Unauthorized", asks, b"");
        }
        WebServer::serve(&remote, request)
    });
    let config = device.config();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(
        outcome,
        Failed::with(SetupFailure::Token { missing: false })
    );
    device.assert_local(&config).await;
    assert!(device.served().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_push_that_the_server_refuses_in_words_was_not_taken() {
    let device = Device::new().await;
    device.note("a.md").await;
    fs::write(
        device.sandbox.remote().join("hooks/pre-receive"),
        "#!/bin/sh\nexit 1\n",
    )
    .expect("hook");
    let server = device.server();
    let config = device.config();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    let message = "The server did not take the notebook. Try again.".to_string();
    assert_eq!(outcome, Failed::with(SetupFailure::Other { message }));
    device.assert_local(&config).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_empty_notebook_takes_no_repository_with_files() {
    let device = Device::new().await;
    device.sandbox.seed(&[("theirs.md", b"theirs\n")]);
    let server = device.server();
    let config = device.config();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(outcome, Failed::with(SetupFailure::Occupied));
    device.assert_local(&config).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_that_cannot_be_saved_leaves_no_address() {
    let device = Device::with(SyncHostType::None, TokenStore::locked()).await;
    device.note("a.md").await;
    let server = device.server();
    let config = device.config();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert!(
        matches!(
            outcome,
            SetupOutcome::Failed {
                failure: SetupFailure::Other { .. }
            }
        ),
        "{outcome:?}"
    );
    assert_eq!(device.address().await, None);
    assert_eq!(device.config(), config);
    assert!(device.served().is_empty());
}

// A server behind a proxy that takes no more than so much at once: it answers the upload with no.
struct Limit;

impl Limit {
    fn server(device: &Device, status: &'static str, on: Arc<AtomicBool>) -> WebServer {
        device.server_that(move |request| {
            let upload = request.method == "POST" && request.target.ends_with("git-receive-pack");
            (upload && on.load(Ordering::SeqCst))
                .then(|| WebServer::reply(status, "X-Test: 1", b""))
        })
    }

    async fn setup_takes_all_back(device: Device) {
        device.note("a.md").await;
        let server = Self::server(&device, "413 Payload Too Large", Arc::new(true.into()));
        let config = device.config();

        let outcome = device.connect(&server.url(), Some(TOKEN)).await;

        let message = "The server did not take the notebook. Try again.".to_string();
        assert_eq!(outcome, Failed::with(SetupFailure::Other { message }));
        device.assert_local(&config).await;
        assert!(device.served().is_empty());
    }

    async fn a_sync_names_the_refusal(device: Device) {
        device.note("a.md").await;
        let on = Arc::new(AtomicBool::new(false));
        let server = Self::server(&device, "413 Payload Too Large", on.clone());
        assert_eq!(
            device.connect(&server.url(), Some(TOKEN)).await,
            SetupOutcome::Done
        );
        on.store(true, Ordering::SeqCst);
        fs::write(device.root.join("b.md"), "b\n").expect("note");

        let state = device.sync().await;

        let SyncState::Failed {
            message,
            needs_token: false,
        } = state
        else {
            panic!("{state:?}");
        };
        assert!(
            message.starts_with("The server refused to take"),
            "{message}"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_push_refused_for_its_size_takes_all_back() {
    Limit::setup_takes_all_back(Device::new().await).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_usual_sync_says_that_the_server_refused_the_sending() {
    Limit::a_sync_names_the_refusal(Device::new().await).await;
}

// The web client of a phone is not the one of libgit2.
#[tokio::test(flavor = "multi_thread")]
async fn a_phone_push_refused_for_its_size_takes_all_back() {
    HttpTransport::install(PlainHttp::ThisDevice).expect("install");
    Limit::setup_takes_all_back(Device::on(SyncHostType::Memory(MemoryHost::new())).await).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_phone_says_that_the_server_refused_the_sending() {
    HttpTransport::install(PlainHttp::ThisDevice).expect("install");
    Limit::a_sync_names_the_refusal(Device::on(SyncHostType::Memory(MemoryHost::new())).await)
        .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_that_fails_at_the_push_sends_later() {
    let device = Device::new().await;
    device.note("a.md").await;
    let server = Limit::server(&device, "503 Service Unavailable", Arc::new(true.into()));

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(outcome, SetupOutcome::SendsLater);
}

// The server has the upload, and the line is gone before it answers.
#[tokio::test(flavor = "multi_thread")]
async fn a_connection_that_drops_at_the_upload_sends_later() {
    let device = Device::new().await;
    device.note("a.md").await;
    let server = device.server_that(|request| {
        let upload = request.method == "POST" && request.target.ends_with("git-receive-pack");
        upload.then(Vec::new)
    });

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    assert_eq!(outcome, SetupOutcome::SendsLater);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_notebook_whose_notes_were_all_deleted_says_so() {
    let device = Device::new().await;
    device.note("a.md").await;
    fs::remove_file(device.root.join("a.md")).expect("delete");
    let server = device.server();
    let config = device.config();

    let outcome = device.connect(&server.url(), Some(TOKEN)).await;

    let message = "The notebook folder holds no files, so Folium changed nothing. Put the files \
                   back, or add a note."
        .to_string();
    assert_eq!(outcome, Failed::with(SetupFailure::Other { message }));
    assert_eq!(device.address().await, None);
    assert_eq!(device.token(), None);
    assert_eq!(device.config(), config);
    assert!(device.served().is_empty());
}
