use std::fs;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use common::structs::{AppEvent, RelayState};
use folium_lib::credentials::TokenStore;
use folium_lib::services::relay::RelayTimes;
use folium_lib::services::sync::{Looked, Schedule, Surface, Trigger};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tokio::time::Instant as Moment;
use tokio_util::sync::CancellationToken;

use super::super::sync::engine_app::EngineApp;
use super::super::sync::git::sandbox::Sandbox;
use super::super::sync::world::World;
use super::fake_server::FakeServer;
use super::relay_device::RelayDevice;
use super::tap::Tap;

const REMOVED: &str = "This device was removed from the server. Join again with a new code.";

#[tokio::test(flavor = "multi_thread")]
async fn a_push_of_one_device_starts_a_sync_of_the_other_within_five_seconds() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = Tap::open().await;
    let times = RelayTimes::default();
    let pc = RelayDevice::started(&world.data, &world.pc.root, times).await;
    let phone_data = sandbox.path().join("phone-app");
    let phone = RelayDevice::started(&phone_data, &world.phone.root, times).await;

    let code = RelayDevice::invite(&server.app);
    pc.joined(&server.address, &code).await;
    let next = pc.relay.device_code().await.expect("a code");
    phone.joined(&server.address, &next).await;
    assert!(phone.app.engine.looks_slow(EngineApp::REPO));
    // The look of a new connection counts in the gap of the rings, so the push comes after it.
    tokio::time::sleep(times.ring_gap + Duration::from_millis(500)).await;

    pc.app.save(&world.pc.root, "peas.md", "peas").await;
    let pushed = Instant::now();
    pc.app.sync().await;
    phone
        .until("sync of the other device", || world.phone.exists("peas.md"))
        .await;
    let taken = pushed.elapsed();
    assert!(taken < Duration::from_secs(5), "{taken:?}");

    phone.relay.stop().await;
    assert!(!phone.app.engine.looks_slow(EngineApp::REPO));
    pc.relay.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn what_the_server_got_is_channels_and_keys_only() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("secret-garden-plan.md", b"dig on monday")]);
    let server = Tap::open().await;
    let app = world.app();
    app.tokens
        .set(EngineApp::REPO, "made-up-git-token")
        .expect("token");
    app.started().await;
    let pc = RelayDevice::new(app, RelayDevice::times());

    let code = RelayDevice::invite(&server.app);
    pc.joined(&server.address, &code).await;
    pc.relay.device_code().await.expect("a code");
    pc.app
        .save(&world.pc.root, "compost-heap.md", "turn it")
        .await;
    pc.app.sync().await;
    world.wait_for("compost-heap.md").await;
    pc.until("ring", || {
        String::from_utf8_lossy(&server.got.lock()).contains("POST /ring/")
    })
    .await;
    assert!(pc.relay.leave().await.expect("leave"));

    let got = String::from_utf8_lossy(&server.got.lock()).into_owned();
    if let Some(file) = std::env::var_os("FOLIUM_RECEIVED") {
        fs::write(file, &got).expect("received");
    }
    let first = world.pc.git(&["rev-list", "--max-parents=0", "HEAD"]);
    let root = world.pc.root.to_string_lossy().into_owned();
    for secret in [
        "secret-garden-plan",
        "compost-heap",
        "dig on monday",
        "turn it",
        "made-up-git-token",
        "remote.git",
        sandbox.remote_url().as_str(),
        root.as_str(),
        "Test",
        first.trim(),
        &world.head(),
    ] {
        assert!(!got.contains(secret), "{secret} in {got}");
    }
    let channel = RelayDevice::channel(&world.pc.root, &sandbox.remote_url());
    assert!(
        got.contains(&format!(r#"{{"channels":["{channel}"]}}"#)),
        "{got}"
    );
    assert!(got.contains(&format!("POST /ring/{channel}")), "{got}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_used_code_is_said_in_plain_words_and_a_removed_device_stops() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = Tap::open().await;
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;

    // With no address nothing runs.
    pc.relay.start().await;
    assert_eq!(pc.relay.state().state, RelayState::Off);
    assert!(server.got.lock().is_empty());

    let code = RelayDevice::invite(&server.app);
    pc.joined(&server.address, &code).await;
    let why = pc
        .relay
        .join(&server.address, &code)
        .await
        .expect_err("used");
    assert_eq!(
        why.to_string(),
        "This code does not work. It may be used already, or too old."
    );

    server.app.accounts().remove(1).expect("remove");
    pc.until("word of the removal", || {
        pc.relay.state().state
            == RelayState::Failed {
                reason: REMOVED.to_string(),
                join_again: true,
            }
    })
    .await;
    assert!(!pc.app.engine.looks_slow(EngineApp::REPO));
    let asked = server.got.lock().len();
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(server.got.lock().len(), asked);
}

#[tokio::test(flavor = "multi_thread")]
async fn leave_forgets_the_key_also_when_the_server_cannot_be_told() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    pc.joined(&server.address, "code").await;
    drop(server);

    assert!(!pc.relay.leave().await.expect("leave"));
    assert_eq!(pc.app.tokens.get("sync-server").expect("store"), None);
    assert_eq!(pc.relay.state().state, RelayState::Off);
    let settings = pc.app.repos.app_settings().await.expect("settings");
    assert_eq!(settings.relay_address, None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_switch_turned_off_while_the_server_answers_stays_off() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    pc.joined(&server.address, "code").await;
    server.says.lock().leave_takes = Duration::from_millis(500);

    let relay = pc.relay.clone();
    let leaving = tokio::spawn(async move { relay.leave().await });
    pc.until("the word to the server", || {
        !server.asked("DELETE /me").is_empty()
    })
    .await;
    let mut settings = pc.app.repos.app_settings().await.expect("settings");
    settings.crash_reports = false;
    pc.app
        .repos
        .set_app_settings(settings)
        .await
        .expect("saved");
    assert!(leaving.await.expect("task").expect("leave"));

    let settings = pc.app.repos.app_settings().await.expect("settings");
    assert!(!settings.crash_reports);
    assert_eq!(settings.relay_address, None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_is_not_sent_to_an_address_that_it_was_not_made_for() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let other = FakeServer::open().await;
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    pc.joined(&server.address, "code").await;
    pc.relay.stop().await;

    let mut settings = pc.app.repos.app_settings().await.expect("settings");
    settings.relay_address = Some(other.address.clone());
    pc.app
        .repos
        .set_app_settings(settings)
        .await
        .expect("saved");
    pc.relay.start().await;

    pc.until("the reason", || {
        matches!(
            pc.relay.state().state,
            RelayState::Failed {
                join_again: true,
                ..
            }
        )
    })
    .await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(other.requests.lock().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_redirect_is_not_followed_so_the_key_goes_to_no_other_host() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let other = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let there = format!("http://{}/listen", other.local_addr().expect("address"));
    server.says.lock().listen = Some(format!(
        "HTTP/1.1 307 X\r\nLocation: {there}\r\nContent-Length: 0\r\n\r\n"
    ));
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    pc.relay.join(&server.address, "code").await.expect("join");

    pc.until("more tries", || server.asked("POST /listen").len() > 2)
        .await;
    let called = tokio::time::timeout(Duration::from_millis(300), other.accept()).await;
    assert!(called.is_err(), "the other host was called");
}

#[tokio::test(flavor = "multi_thread")]
async fn silence_and_a_long_line_end_the_connection() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let times = RelayTimes {
        silence: Duration::from_millis(400),
        ..RelayDevice::times()
    };
    let pc = RelayDevice::started(&world.data, &world.pc.root, times).await;
    pc.joined(&server.address, "code").await;
    pc.until("a new connection after the silence", || {
        server.asked("POST /listen").len() > 1
    })
    .await;
    pc.relay.stop().await;

    let pc = RelayDevice::new(EngineApp::open(&world.data), RelayDevice::times());
    pc.joined(&server.address, "code").await;
    let before = server.asked("POST /listen").len();
    server.send(&"a".repeat(1000));
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(server.asked("POST /listen").len(), before);
    server.send(&"a".repeat(1025));
    pc.until("a new connection after the long line", || {
        server.asked("POST /listen").len() > before
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_connection_looks_once_and_a_ring_looks_at_its_own_repo_only() {
    let one = Sandbox::new(false);
    let mut first = World::new(&one, &[("beans.md", b"beans")]);
    let two = Sandbox::new(false);
    let mut second = World::new(&two, &[("leeks.md", b"leeks")]);
    let server = FakeServer::open().await;
    let app = EngineApp::new(&first.data, &first.pc.root, |_| {});
    RelayDevice::add_repo(&first.data, "two", &second.pc.root);
    app.started().await;
    let pc = RelayDevice::new(app, RelayDevice::times());
    pc.synced("two").await;

    // New before there is a connection.
    first.phone.write("peas.md", "peas");
    first.phone.sync();
    pc.joined(&server.address, "code").await;
    pc.until("the look of a new connection", || {
        first.pc.exists("peas.md")
    })
    .await;
    assert!(pc.app.engine.looks_slow("two"));
    tokio::time::sleep(Duration::from_millis(500)).await;

    first.phone.write("kale.md", "kale");
    first.phone.sync();
    second.phone.write("chard.md", "chard");
    second.phone.sync();
    server.send(&RelayDevice::channel(&first.pc.root, &one_address(&first)));
    pc.until("the ring", || first.pc.exists("kale.md")).await;
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert!(!second.pc.exists("chard.md"));

    // The regular looks come back when the connection ends, with one look at once.
    server.says.lock().listen = Some("HTTP/1.1 502 X\r\nContent-Length: 0\r\n\r\n".to_string());
    server.end_streams();
    pc.until("the look at the end", || second.pc.exists("chard.md"))
        .await;
    assert!(!pc.app.engine.looks_slow("two"));
    let reason = "The server is starting again or cannot be reached.".to_string();
    pc.until("the reason", || {
        pc.relay.state().state
            == RelayState::Failed {
                reason: reason.clone(),
                join_again: false,
            }
    })
    .await;
}

fn one_address(world: &World<'_>) -> String {
    world
        .pc
        .git(&["remote", "get-url", "origin"])
        .trim()
        .to_string()
}

#[tokio::test(flavor = "multi_thread")]
async fn rings_that_come_without_end_cause_one_look_in_each_gap() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let times = RelayTimes {
        ring_gap: Duration::from_secs(3),
        ..RelayDevice::times()
    };
    let gap = times.ring_gap;
    let pc = RelayDevice::started(&world.data, &world.pc.root, times).await;
    pc.joined(&server.address, "code").await;
    let channel = RelayDevice::channel(&world.pc.root, &one_address(&world));
    tokio::time::sleep(gap + Duration::from_millis(100)).await;

    world.phone.write("peas.md", "peas");
    world.phone.sync();
    let first = Instant::now();
    server.send(&channel);
    pc.until("the first ring", || world.pc.exists("peas.md"))
        .await;

    world.phone.write("kale.md", "kale");
    world.phone.sync();
    for _ in 0..20 {
        server.send(&channel);
    }
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert!(
        !world.pc.exists("kale.md"),
        "a look before the gap was over"
    );
    pc.until("the ring after the gap", || world.pc.exists("kale.md"))
        .await;
    assert!(first.elapsed() >= Duration::from_secs(3));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_ring_that_is_refused_goes_out_again_after_a_reconnect() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    server.says.lock().rings = vec![403];
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    pc.joined(&server.address, "code").await;

    pc.app.save(&world.pc.root, "peas.md", "peas").await;
    pc.app.sync().await;
    world.wait_for("peas.md").await;
    pc.until("the ring", || server.asked("POST /ring/").len() == 1)
        .await;
    server.end_streams();
    pc.until("the ring again", || server.asked("POST /ring/").len() == 2)
        .await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(server.asked("POST /ring/").len(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_first_hundred_repos_are_on_the_server_and_the_rest_are_counted() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let app = EngineApp::new(&world.data, &world.pc.root, |_| {});
    for number in 0..100 {
        let root = sandbox.path().join(format!("bed-{number}"));
        let repo = git2::Repository::init(&root).expect("init");
        let tree = repo
            .treebuilder(None)
            .and_then(|t| t.write())
            .expect("tree");
        let tree = repo.find_tree(tree).expect("tree");
        let who = git2::Signature::now("Tester", "tester@example.invalid").expect("who");
        repo.commit(Some("HEAD"), &who, &who, "start", &tree, &[])
            .expect("commit");
        repo.remote(
            "origin",
            &format!("https://example.invalid/bed-{number}.git"),
        )
        .expect("remote");
        RelayDevice::add_repo(&world.data, &format!("bed-{number}"), &root);
    }
    let pc = RelayDevice::new(app, RelayDevice::times());
    pc.joined(&server.address, "code").await;

    assert_eq!(pc.relay.state().repos_left_out, 1);
    let listen = server.asked("POST /listen").remove(0);
    let body = listen.split_once("\r\n\r\n").expect("a body").1;
    let sent: serde_json::Value = serde_json::from_str(body).expect("json");
    assert_eq!(sent["channels"].as_array().expect("channels").len(), 100);
    assert!(pc.app.engine.looks_slow(EngineApp::REPO));
    assert!(!pc.app.engine.looks_slow("bed-99"));
}

#[test]
fn a_ring_brings_one_look_without_waiting_for_a_slow_one() {
    let start = Moment::now();
    let mut schedule = Schedule::new(start, Duration::from_secs(10), Schedule::PERIOD);
    schedule.started();
    schedule.finished(start, None);
    schedule.set_slow(true);
    let slow = start + Duration::from_secs(120);
    assert_eq!(schedule.look_due(), Some(slow));

    let rung = start + Duration::from_secs(1);
    schedule.trigger(rung, Trigger::Ring);
    assert_eq!(schedule.look_due(), Some(rung));
    schedule.looked(rung, Looked::Same);
    assert!(schedule.look_due().is_some_and(|due| due > rung));
    assert!(schedule.due() > rung);

    // A repo that cannot be looked at, as one over SSH, syncs.
    schedule.trigger(rung, Trigger::Ring);
    schedule.looked(rung, Looked::Skipped);
    assert_eq!(schedule.due(), rung);
}

#[tokio::test(start_paused = true)]
async fn a_ring_during_a_look_starts_a_new_look() {
    let started = Arc::new(AtomicU32::new(0));
    let count = started.clone();
    let (triggers, receiver) = mpsc::channel(8);
    let cancel = CancellationToken::new();
    let schedule = Schedule::new(Moment::now(), Duration::from_secs(10), Schedule::PERIOD);
    let task = tokio::spawn(schedule.drive(
        receiver,
        cancel.clone(),
        || async { (None, true) },
        || Some(Surface::Open),
        move || {
            count.fetch_add(1, Ordering::SeqCst);
            std::future::pending::<Looked>()
        },
    ));
    // The first sync ends.
    tokio::time::sleep(Duration::from_secs(1)).await;
    triggers.send(Trigger::Slow(true)).await.expect("send");
    for rings in 1..=2 {
        triggers.send(Trigger::Ring).await.expect("send");
        tokio::time::sleep(Duration::from_secs(1)).await;
        // The look that runs may have read the server before this ring.
        assert_eq!(started.load(Ordering::SeqCst), rings);
    }
    cancel.cancel();
    task.await.expect("ends");
}

// A device on a phone with one edit that is not sent, joined to the fake server.
async fn with_a_waiting_edit(world: &World<'_>, server: &FakeServer) -> RelayDevice {
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    pc.joined(&server.address, "code").await;
    pc.app.save(&world.pc.root, "peas.md", "peas").await;
    pc
}

#[tokio::test(flavor = "multi_thread")]
async fn a_phone_that_leaves_with_an_edit_sends_it_and_rings_before_it_lets_go() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let pc = with_a_waiting_edit(&world, &server).await;

    pc.app.engine.leave();
    let off = tokio::spawn(pc.relay.screen(false));
    world.wait_for("peas.md").await;
    pc.until("the ring", || server.asked("POST /ring/").len() == 1)
        .await;
    off.await.expect("off");
    pc.until("the end of the connection", || {
        pc.relay.state().state == RelayState::Off
    })
    .await;
    assert!(!pc.app.engine.looks_slow(EngineApp::REPO));
    assert_eq!(server.asked("POST /listen").len(), 1);

    pc.app.engine.came_back();
    pc.relay.screen(true).await;
    pc.until("a connection again", || {
        pc.relay.state().state == RelayState::Connected
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_phone_that_comes_back_before_the_send_ended_keeps_its_connection() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let pc = with_a_waiting_edit(&world, &server).await;

    pc.app.engine.leave();
    let off = tokio::spawn(pc.relay.screen(false));
    pc.app.engine.came_back();
    pc.relay.screen(true).await;
    off.await.expect("off");

    tokio::time::sleep(Duration::from_secs(2)).await;
    assert_eq!(pc.relay.state().state, RelayState::Connected);
    assert_eq!(server.asked("POST /listen").len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_last_word_of_the_screen_wins_in_any_order_of_the_tasks() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    pc.joined(&server.address, "code").await;

    let off = pc.relay.screen(false);
    let on = pc.relay.screen(true);
    on.await;
    off.await;

    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(pc.relay.state().state, RelayState::Connected);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_ring_with_no_answer_never_holds_an_end_and_stops_the_other_rings() {
    let one = Sandbox::new(false);
    let first = World::new(&one, &[("beans.md", b"beans")]);
    let two = Sandbox::new(false);
    let second = World::new(&two, &[("leeks.md", b"leeks")]);
    let server = FakeServer::open().await;
    server.says.lock().deaf_to_rings = true;
    let app = EngineApp::new(&first.data, &first.pc.root, |_| {});
    RelayDevice::add_repo(&first.data, "two", &second.pc.root);
    app.started().await;
    let times = RelayTimes {
        answer: Duration::from_secs(1),
        ..RelayDevice::times()
    };
    let pc = RelayDevice::new(app, times);
    pc.joined(&server.address, "code").await;

    pc.relay.ring(EngineApp::REPO);
    pc.relay.ring("two");
    pc.until("a ring", || !server.asked("POST /ring/").is_empty())
        .await;
    tokio::time::sleep(Duration::from_millis(2500)).await;
    assert_eq!(server.asked("POST /ring/").len(), 1);

    // As the rings wait again for an answer, every way out is taken at once.
    let long = RelayTimes {
        answer: Duration::from_secs(20),
        ..RelayDevice::times()
    };
    pc.relay.stop().await;
    let pc = RelayDevice::new(EngineApp::open(&first.data), long);
    for end in ["stop", "leave", "join", "screen"] {
        pc.joined(&server.address, "code").await;
        let before = server.asked("POST /ring/").len();
        pc.relay.ring(EngineApp::REPO);
        pc.until("a ring", || server.asked("POST /ring/").len() > before)
            .await;
        let began = Instant::now();
        match end {
            "stop" => pc.relay.stop().await,
            "leave" => drop(pc.relay.leave().await.expect("leave")),
            "join" => pc.relay.join(&server.address, "code").await.expect("join"),
            _ => pc.relay.screen(false).await,
        }
        assert!(began.elapsed() < Duration::from_secs(3), "{end}");
        if end == "screen" {
            pc.relay.screen(true).await;
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_look_of_a_new_connection_counts_in_the_gap_and_a_held_look_comes() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let times = RelayTimes {
        ring_gap: Duration::from_secs(3),
        ..RelayDevice::times()
    };
    let pc = RelayDevice::started(&world.data, &world.pc.root, times).await;
    let channel = RelayDevice::channel(&world.pc.root, &one_address(&world));
    pc.joined(&server.address, "code").await;
    let connected = Instant::now();
    tokio::time::sleep(Duration::from_millis(300)).await;

    world.phone.write("peas.md", "peas");
    world.phone.sync();
    server.send(&channel);
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert!(
        !world.pc.exists("peas.md"),
        "a look before the gap was over"
    );
    pc.until("the held look", || world.pc.exists("peas.md"))
        .await;
    assert!(connected.elapsed() >= Duration::from_millis(2900));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_store_that_cannot_be_read_keeps_the_address_and_is_tried_again() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    drop(world.app());
    let tokens = TokenStore::LockedAtFirst(AtomicU32::new(3), Default::default());
    let app = EngineApp::open_with(&world.data, tokens);
    app.tokens
        .set("sync-server", &format!("{}\nmade-up-key", server.address))
        .expect("set");
    let mut settings = app.repos.app_settings().await.expect("settings");
    settings.relay_address = Some(server.address.clone());
    app.repos.set_app_settings(settings).await.expect("saved");
    let times = RelayTimes {
        first_wait: Duration::from_millis(300),
        longest_wait: Duration::from_millis(300),
        ..RelayDevice::times()
    };
    let pc = RelayDevice::new(app, times);

    pc.relay.start().await;

    let failed = RelayState::Failed {
        reason: "The key of the sync server could not be read on this device.".to_string(),
        join_again: false,
    };
    pc.until("the reason", || pc.relay.state().state == failed)
        .await;
    assert!(server.requests.lock().is_empty());
    pc.until("a connection", || {
        pc.relay.state().state == RelayState::Connected
    })
    .await;
    let settings = pc.app.repos.app_settings().await.expect("settings");
    assert_eq!(settings.relay_address, Some(server.address.clone()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_ring_that_failed_is_tried_again_after_its_wait() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    server.says.lock().rings = vec![502];
    let times = RelayTimes {
        ring_retry: Duration::from_secs(2),
        ..RelayDevice::times()
    };
    let pc = RelayDevice::started(&world.data, &world.pc.root, times).await;
    pc.joined(&server.address, "code").await;

    pc.relay.ring(EngineApp::REPO);
    pc.until("the ring", || server.asked("POST /ring/").len() == 1)
        .await;
    // Another push does not bring the same channel before its wait.
    pc.relay.ring(EngineApp::REPO);
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(server.asked("POST /ring/").len(), 1);
    pc.until("the ring again", || server.asked("POST /ring/").len() == 2)
        .await;
    assert_eq!(server.asked("POST /listen").len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn bytes_with_no_line_are_no_sign_of_life_and_a_flood_of_lines_ends() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let times = RelayTimes {
        silence: Duration::from_millis(500),
        ..RelayDevice::times()
    };
    let pc = RelayDevice::started(&world.data, &world.pc.root, times).await;
    pc.joined(&server.address, "code").await;
    for _ in 0..15 {
        server.send_part("a");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(server.asked("POST /listen").len() > 1);
    pc.relay.stop().await;

    let pc = RelayDevice::new(EngineApp::open(&world.data), RelayDevice::times());
    pc.joined(&server.address, "code").await;
    let before = server.asked("POST /listen").len();
    for _ in 0..150 {
        server.send(".");
        tokio::time::sleep(Duration::from_millis(2)).await;
    }
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(server.asked("POST /listen").len(), before);
    for _ in 0..200 {
        server.send(".");
        tokio::time::sleep(Duration::from_millis(2)).await;
    }
    pc.until("a new connection after the flood", || {
        server.asked("POST /listen").len() > before
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_screen_that_goes_and_comes_and_a_repo_that_comes_and_goes() {
    let one = Sandbox::new(false);
    let first = World::new(&one, &[("beans.md", b"beans")]);
    let two = Sandbox::new(false);
    let second = World::new(&two, &[("leeks.md", b"leeks")]);
    let server = FakeServer::open().await;
    let pc = RelayDevice::started(&first.data, &first.pc.root, RelayDevice::times()).await;
    pc.joined(&server.address, "code").await;

    pc.relay.screen(false).await;
    pc.until("off", || pc.relay.state().state == RelayState::Off)
        .await;
    assert!(!pc.app.engine.looks_slow(EngineApp::REPO));
    pc.relay.screen(true).await;
    pc.until("connected", || {
        pc.relay.state().state == RelayState::Connected
    })
    .await;
    assert!(pc.app.engine.looks_slow(EngineApp::REPO));

    let channels = || {
        let listen = server.asked("POST /listen").pop().expect("a listen");
        let body = listen.split_once("\r\n\r\n").expect("a body").1;
        let sent: serde_json::Value = serde_json::from_str(body).expect("json");
        sent["channels"].as_array().expect("channels").len()
    };
    assert_eq!(channels(), 1);
    RelayDevice::add_repo(&first.data, "two", &second.pc.root);
    pc.app.events.publish(AppEvent::RepoAdded {
        repo_id: "two".to_string(),
    });
    pc.until("the longer list", || channels() == 2).await;
    pc.until("slow looks", || pc.app.engine.looks_slow("two"))
        .await;
    pc.app.repos.remove("two").await.expect("removed");
    pc.until("the shorter list", || channels() == 1).await;
    pc.until("usual looks", || !pc.app.engine.looks_slow("two"))
        .await;
}

#[tokio::test(start_paused = true)]
async fn the_full_sync_stays_at_five_minutes_while_the_looks_are_slow() {
    let syncs = Arc::new(AtomicU32::new(0));
    let count = syncs.clone();
    let (triggers, receiver) = mpsc::channel(8);
    let cancel = CancellationToken::new();
    let schedule = Schedule::new(Moment::now(), Duration::from_secs(10), Schedule::PERIOD);
    let task = tokio::spawn(schedule.drive(
        receiver,
        cancel.clone(),
        move || {
            count.fetch_add(1, Ordering::SeqCst);
            async { (None, true) }
        },
        || Some(Surface::Open),
        || async { Looked::Same },
    ));
    triggers.send(Trigger::Slow(true)).await.expect("send");

    tokio::time::sleep(Duration::from_secs(299)).await;
    assert_eq!(syncs.load(Ordering::SeqCst), 1);
    tokio::time::sleep(Duration::from_secs(2)).await;
    assert_eq!(syncs.load(Ordering::SeqCst), 2);
    cancel.cancel();
    task.await.expect("ends");
}

#[tokio::test(flavor = "multi_thread")]
async fn with_all_sync_off_there_is_no_connection_until_it_is_on_again() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    pc.joined(&server.address, "code").await;

    pc.app.pause(true).await;
    pc.relay.paused_changed().await;
    assert_eq!(pc.relay.state().state, RelayState::Off);
    assert!(!pc.app.engine.looks_slow(EngineApp::REPO));

    // Nothing of the app's own connects: not its start, the screen or a change.
    let asked = server.requests.lock().len();
    pc.relay.stop().await;
    pc.relay.start().await;
    pc.relay.screen(false).await;
    pc.relay.screen(true).await;
    pc.app.save(&world.pc.root, "peas.md", "peas").await;
    pc.app.sync().await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(server.requests.lock().len(), asked);
    assert_eq!(pc.relay.state().state, RelayState::Off);

    pc.app.pause(false).await;
    pc.relay.paused_changed().await;
    pc.until("connected again", || {
        pc.relay.state().state == RelayState::Connected
    })
    .await;
    pc.relay.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_pause_ends_the_retries_and_a_join_by_hand_does_not_connect() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("beans.md", b"beans")]);
    let server = FakeServer::open().await;
    server.says.lock().listen = Some("HTTP/1.1 500 X\r\nContent-Length: 0\r\n\r\n".to_string());
    let pc = RelayDevice::started(&world.data, &world.pc.root, RelayDevice::times()).await;
    pc.relay.join(&server.address, "code").await.expect("join");
    pc.until("more tries", || server.asked("POST /listen").len() > 2)
        .await;

    pc.app.pause(true).await;
    pc.relay.paused_changed().await;
    let tries = server.asked("POST /listen").len();
    tokio::time::sleep(Duration::from_millis(600)).await;
    assert_eq!(server.asked("POST /listen").len(), tries);

    // The person may still join on purpose.
    pc.relay.join(&server.address, "code").await.expect("join");
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(server.asked("POST /join").len(), 2);
    assert_eq!(server.asked("POST /listen").len(), tries);
    assert_eq!(pc.relay.state().state, RelayState::Off);
}
