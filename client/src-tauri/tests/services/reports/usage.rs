use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use chrono::NaiveDate;
use common::errors::SyncError;
use common::request::AddRepo;
use common::structs::{AppEvent, AppSettings, CloneOutcome, JoinOutcome, UsageEvent};
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::host::SyncHostType;
use folium_lib::services::reports::{
    BoxKind, DeviceFacts, FrontWatch, ReportKeys, ReportService, UsageListener,
};
use parking_lot::Mutex;
use serde_json::Value;
use tempfile::TempDir;
use tokio::sync::broadcast::Receiver;
use tokio_util::sync::CancellationToken;

use super::super::relay::relay_device::RelayDevice;
use super::super::relay::tap::Tap;
use super::super::sync::git::http::web_server::WebServer;
use super::super::sync::git::sandbox::Sandbox;
use super::super::sync::world::World;

// The reports of one device, which holds over a restart. Nothing is ever sent here.
struct Usage {
    data: TempDir,
}

impl Usage {
    fn new() -> Self {
        Self {
            data: tempfile::tempdir().unwrap(),
        }
    }

    // One run of the app, where the person said this to "Share".
    fn start(&self, share: Option<bool>) -> Arc<ReportService> {
        self.start_on(DeviceFacts::current(), share)
    }

    fn start_on(&self, facts: DeviceFacts, share: Option<bool>) -> Arc<ReportService> {
        let keys = ReportKeys::new(
            None,
            Some("phc_madeup".to_string()),
            Some("https://reports.example".to_string()),
        );
        let reports = Arc::new(ReportService::new(
            self.data.path().to_path_buf(),
            facts,
            &keys,
        ));
        reports.follow(&AppSettings {
            usage_data: share,
            ..AppSettings::default()
        });
        reports
    }

    fn events(reports: &ReportService) -> Vec<Value> {
        reports
            .report_box()
            .waiting()
            .iter()
            .filter(|report| report.kind() == BoxKind::Usage)
            .map(|report| serde_json::from_slice(&report.bytes().unwrap()).unwrap())
            .collect()
    }

    fn day(day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2027, 1, day).unwrap()
    }

    // Every field of an event, so that no other one can slip in.
    fn fields(event: &Value) -> Vec<String> {
        let mut fields: Vec<String> = event.as_object().unwrap().keys().cloned().collect();
        fields.extend(
            event["properties"]
                .as_object()
                .unwrap()
                .keys()
                .map(|key| format!("properties.{key}")),
        );
        fields.sort();
        fields
    }

    fn expected(extra: &[&str]) -> Vec<String> {
        let mut fields: Vec<String> = [
            "distinct_id",
            "event",
            "properties",
            "properties.app_version",
            "properties.form",
            "properties.system",
            "properties.system_version",
            "timestamp",
            "uuid",
        ]
        .into_iter()
        .chain(extra.iter().copied())
        .map(str::to_string)
        .collect();
        fields.sort();
        fields
    }

    async fn until(done: impl Fn() -> bool) {
        tokio::time::timeout(Duration::from_secs(10), async {
            while !done() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("it did not happen");
    }
}

// The app of one device with an empty list, which writes its events into the box.
struct Cloning {
    core: SyncCore,
    // Held, so that its folder lives as long as the app.
    _usage: Usage,
    reports: Arc<ReportService>,
    end: CancellationToken,
}

impl Cloning {
    fn new(sandbox: &Sandbox) -> Self {
        let paths = AppPaths::new(sandbox.path().join("data"), sandbox.path().join("cache"));
        let core = SyncCore::new(
            paths,
            Arc::new(TokenStore::memory()),
            Arc::new(SyncHostType::None),
        );
        let usage = Usage::new();
        let reports = usage.start(Some(true));
        let end = CancellationToken::new();
        let listener = UsageListener::new(reports.clone(), core.events.subscribe());
        tokio::spawn(listener.run(end.clone()));
        Self {
            core,
            _usage: usage,
            reports,
            end,
        }
    }

    fn request(url: String, root: Option<&Path>) -> AddRepo {
        AddRepo::Clone {
            url,
            root: root.map(|root| root.to_string_lossy().into_owned()),
            token: None,
            clone_id: "one".to_string(),
            sync: false,
            waiting: None,
        }
    }

    async fn event(&self) -> Value {
        Usage::until(|| !Usage::events(&self.reports).is_empty()).await;
        let events = Usage::events(&self.reports);
        assert_eq!(events.len(), 1);
        events[0].clone()
    }

    // Waits for the first word of the clone.
    async fn began(events: &mut Receiver<AppEvent>) {
        loop {
            let event = tokio::time::timeout(Duration::from_secs(5), events.recv())
                .await
                .expect("no progress")
                .expect("events");
            if matches!(event, AppEvent::CloneProgress(_)) {
                return;
            }
        }
    }
}

impl Drop for Cloning {
    fn drop(&mut self) {
        self.end.cancel();
    }
}

#[test]
fn a_day_in_front_counts_once() {
    let usage = Usage::new();
    let reports = usage.start(Some(true));

    reports.app_used(Usage::day(2));
    reports.app_used(Usage::day(2));
    // Nor after a restart.
    let next = usage.start(Some(true));
    next.app_used(Usage::day(2));

    let events = Usage::events(&next);
    assert_eq!(events.len(), 1);
    assert_eq!(events[0]["event"], "AppUsed");
    assert_eq!(events[0]["distinct_id"], next.installation().id());
    assert_eq!(Usage::fields(&events[0]), Usage::expected(&[]));
}

#[tokio::test]
async fn the_next_day_counts_again_without_a_restart() {
    let usage = Usage::new();
    let reports = usage.start(Some(true));
    let today = Arc::new(Mutex::new(Usage::day(2)));
    let (front, end) = (FrontWatch::new(), CancellationToken::new());
    let clock = today.clone();
    let watching = tokio::spawn(front.follow(
        reports.clone(),
        Duration::from_millis(20),
        move || *clock.lock(),
        end.clone(),
    ));

    front.set(true);
    Usage::until(|| Usage::events(&reports).len() == 1).await;
    // Many looks of the same day.
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(Usage::events(&reports).len(), 1);
    *today.lock() = Usage::day(3);
    Usage::until(|| Usage::events(&reports).len() == 2).await;

    end.cancel();
    watching.await.unwrap();
}

#[test]
fn a_clock_that_moves_back_counts_nothing() {
    let usage = Usage::new();
    let reports = usage.start(Some(true));

    reports.app_used(Usage::day(5));
    reports.app_used(Usage::day(4));
    let next = usage.start(Some(true));
    next.app_used(Usage::day(4));
    next.app_used(Usage::day(5));

    assert_eq!(Usage::events(&next).len(), 1);
}

#[test]
fn a_saved_day_far_ahead_does_not_stop_the_count() {
    let usage = Usage::new();
    let reports = usage.start(Some(true));

    // The clock was ahead on this day.
    reports.app_used(Usage::day(20));
    let next = usage.start(Some(true));
    next.app_used(Usage::day(5));
    next.app_used(Usage::day(5));

    assert_eq!(Usage::events(&next).len(), 2);
}

// A sign-in that leaves the window away says nothing about the front.
#[tokio::test]
async fn a_start_hidden_at_sign_in_does_not_count() {
    let usage = Usage::new();
    let reports = usage.start(Some(true));
    let (front, end) = (FrontWatch::new(), CancellationToken::new());
    let watching = tokio::spawn(front.follow(
        reports.clone(),
        Duration::from_millis(10),
        || Usage::day(2),
        end.clone(),
    ));

    front.look();
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(Usage::events(&reports).is_empty());

    front.set(true);
    Usage::until(|| Usage::events(&reports).len() == 1).await;
    end.cancel();
    watching.await.unwrap();
}

// "Share" comes while the window is in front: that day counts.
#[tokio::test]
async fn share_counts_the_day_on_which_it_was_pressed() {
    let usage = Usage::new();
    let reports = usage.start(None);
    let (front, end) = (FrontWatch::new(), CancellationToken::new());
    let watching = tokio::spawn(front.follow(
        reports.clone(),
        Duration::from_secs(3600),
        || Usage::day(2),
        end.clone(),
    ));
    front.set(true);
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(Usage::events(&reports).is_empty());

    reports.follow(&AppSettings {
        usage_data: Some(true),
        ..AppSettings::default()
    });
    front.look();

    Usage::until(|| Usage::events(&reports).len() == 1).await;
    end.cancel();
    watching.await.unwrap();
}

#[test]
fn nothing_is_written_before_share() {
    for share in [None, Some(false)] {
        let usage = Usage::new();
        let reports = usage.start(share);

        reports.app_used(Usage::day(2));
        reports.usage(UsageEvent::SyncServerJoined {
            outcome: JoinOutcome::Worked,
        });

        assert!(reports.report_box().waiting().is_empty(), "{share:?}");
        // The day was not used up.
        let next = usage.start(Some(true));
        next.app_used(Usage::day(2));
        assert_eq!(Usage::events(&next).len(), 1, "{share:?}");
    }
}

// The model goes with a crash only.
#[test]
fn no_usage_event_holds_the_model_of_the_device() {
    let facts = DeviceFacts::from_android(|name| {
        (name == "ro.product.model").then(|| "Madeup Model 7".to_string())
    });
    assert_eq!(facts.model.as_deref(), Some("Madeup Model 7"));
    let reports = Usage::new().start_on(facts, Some(true));

    reports.app_used(Usage::day(2));
    reports.usage(UsageEvent::NotebookCloned {
        seconds: 3,
        size: 1,
        outcome: CloneOutcome::Worked,
    });
    reports.usage(UsageEvent::SyncServerJoined {
        outcome: JoinOutcome::Worked,
    });

    let events = Usage::events(&reports);
    assert_eq!(events.len(), 3);
    for event in events {
        assert!(!event.to_string().contains("Madeup Model"), "{event}");
    }
}

#[test]
fn a_clone_size_is_told_as_one_of_three_groups() {
    let usage = Usage::new();
    let reports = usage.start(Some(true));
    for size in [0, 9_999_999, 10_000_000, 100_000_000, 100_000_001] {
        reports.usage(UsageEvent::NotebookCloned {
            seconds: 3,
            size,
            outcome: CloneOutcome::Worked,
        });
    }

    let told: Vec<String> = Usage::events(&reports)
        .iter()
        .map(|event| event["properties"]["size"].as_str().unwrap().to_string())
        .collect();

    let small = "under 10 MB";
    let middle = "10 to 100 MB";
    assert_eq!(told, [small, small, middle, middle, "over 100 MB"]);
}

#[test]
fn the_kind_of_a_failed_clone_comes_from_the_error_type() {
    for (error, kind) in [
        (SyncError::Stopped, "cancelled"),
        (SyncError::Auth, "refused"),
        (SyncError::Forbidden, "refused"),
        (SyncError::Network("made-up".to_string()), "no_answer"),
        (SyncError::NoRepoThere, "no_repository"),
        (SyncError::Certificate("made-up".to_string()), "certificate"),
        (SyncError::Io("made-up".to_string()), "disk"),
        (SyncError::Git("made-up".to_string()), "other"),
    ] {
        assert_eq!(CloneOutcome::of(Some(&error)).as_str(), kind, "{error:?}");
    }
    assert_eq!(CloneOutcome::of(None).as_str(), "other");
}

#[tokio::test]
async fn a_clone_says_time_size_and_that_it_worked() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("beans.md", b"beans"), ("beds/peas.md", b"peas")]);
    let server = WebServer::git(sandbox.remote(), None);
    let app = Cloning::new(&sandbox);
    let root = sandbox.path().join("garden");

    app.core
        .repos
        .add(Cloning::request(server.url(), Some(&root)))
        .await
        .expect("clone");

    let event = app.event().await;
    assert_eq!(event["event"], "NotebookCloned");
    let told = &event["properties"];
    assert_eq!(told["outcome"], "worked");
    assert_eq!(told["size"], "under 10 MB");
    assert!(told["seconds"].as_u64().is_some_and(|s| s < 10), "{told}");
    let extra = [
        "properties.outcome",
        "properties.seconds",
        "properties.size",
    ];
    assert_eq!(Usage::fields(&event), Usage::expected(&extra));
}

#[tokio::test]
async fn a_failed_clone_says_its_kind_and_no_address() {
    let sandbox = Sandbox::new(false);
    let app = Cloning::new(&sandbox);
    let root = sandbox.path().join("garden");
    let url = "http://someone:made-up-token@127.0.0.1:1/garden.git".to_string();

    let failed = app.core.repos.add(Cloning::request(url, Some(&root))).await;

    assert!(failed.is_err());
    let event = app.event().await;
    assert_eq!(event["properties"]["outcome"], "no_answer");
    let text = event.to_string();
    for secret in ["127.0.0.1", "someone", "made-up-token", "garden"] {
        assert!(!text.contains(secret), "{text}");
    }
}

#[tokio::test]
async fn a_cancelled_clone_says_cancelled() {
    let sandbox = Sandbox::new(false);
    // A server that takes the connection and says nothing for a while.
    let server = WebServer::answering(|_| {
        std::thread::sleep(Duration::from_secs(4));
        WebServer::reply("404 Not Found", "X-Test: 1", b"")
    });
    let app = Cloning::new(&sandbox);
    let mut events = app.core.events.subscribe();
    let (repos, url) = (app.core.repos.clone(), server.url());
    let running = tokio::spawn(async move { repos.add(Cloning::request(url, None)).await });
    Cloning::began(&mut events).await;

    app.core.repos.cancel_clone("one");
    assert!(running.await.unwrap().is_err());

    assert_eq!(app.event().await["properties"]["outcome"], "cancelled");
}

#[tokio::test]
async fn a_cancel_while_the_clone_waits_for_the_list_says_cancelled() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("beans.md", b"beans")]);
    let server = WebServer::git(sandbox.remote(), None);
    let app = Cloning::new(&sandbox);
    let mut events = app.core.events.subscribe();
    let root = sandbox.path().join("garden");
    let request = Cloning::request(server.url(), Some(&root));
    let repos = app.core.repos.clone();
    let running = tokio::spawn(async move { repos.add(request).await });
    Cloning::began(&mut events).await;
    let held = app.core.repos.pause_list().await;
    Usage::until(|| root.join("beans.md").is_file()).await;

    app.core.repos.cancel_clone("one");
    drop(held);

    assert!(running.await.unwrap().is_err());
    assert_eq!(app.event().await["properties"]["outcome"], "cancelled");
}

// No transfer was started, so there is nothing to tell.
#[tokio::test]
async fn an_address_that_cannot_be_read_and_a_full_folder_give_no_event() {
    let sandbox = Sandbox::new(false);
    let app = Cloning::new(&sandbox);
    let mut events = app.core.events.subscribe();
    let full = sandbox.path().join("full");
    fs::create_dir(&full).unwrap();
    fs::write(full.join("a"), "a").unwrap();

    for request in [
        Cloning::request("https://a garden/notes.git".to_string(), None),
        Cloning::request(sandbox.remote_url(), Some(&full)),
    ] {
        assert!(app.core.repos.add(request).await.is_err());
    }

    let told = std::iter::from_fn(|| events.try_recv().ok())
        .filter(|event| matches!(event, AppEvent::Usage(_)))
        .count();
    assert_eq!(told, 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wrong_invite_code_says_bad_code() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = Tap::open().await;
    let device = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    let usage = Usage::new();
    let reports = usage.start(Some(true));
    let end = CancellationToken::new();
    let listener = UsageListener::new(reports.clone(), device.app.events.subscribe());
    tokio::spawn(listener.run(end.clone()));
    let right = RelayDevice::invite(&server.app);

    for (address, code) in [
        ("not an address", "made-up-code"),
        ("http://127.0.0.1:1", "made-up-code"),
        (server.address.as_str(), "made-up-code"),
        (server.address.as_str(), right.as_str()),
    ] {
        let _ = device.relay.join(address, code).await;
    }

    Usage::until(|| Usage::events(&reports).len() == 4).await;
    let events = Usage::events(&reports);
    let told: Vec<&str> = events
        .iter()
        .map(|event| event["properties"]["outcome"].as_str().unwrap())
        .collect();
    assert_eq!(told, ["bad_address", "no_answer", "bad_code", "worked"]);
    for event in &events {
        assert_eq!(event["event"], "SyncServerJoined");
        assert_eq!(
            Usage::fields(event),
            Usage::expected(&["properties.outcome"])
        );
        let text = event.to_string();
        for secret in ["127.0.0.1", "made-up-code", right.as_str()] {
            assert!(!text.contains(secret), "{text}");
        }
    }
    device.relay.stop().await;
    end.cancel();
}
