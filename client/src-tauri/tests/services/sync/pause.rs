use std::io::ErrorKind;
use std::net::TcpListener;
use std::time::Duration;

use common::structs::sync::backend::StopFlag;
use common::structs::{DeletionAnswer, SyncState};
use folium_lib::services::sync::{Look, Looked, RunAnswer};

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;
use super::unsent::{DEAD, Waiting};
use super::world::World;

// A server that only counts who comes to it.
struct Silent(TcpListener);

impl Silent {
    fn on(world: &World<'_>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        Waiting::remote(world, &format!("http://127.0.0.1:{port}/r.git"));
        Self(listener)
    }

    fn assert_nobody_came(&self) {
        match self.0.accept() {
            Err(e) if e.kind() == ErrorKind::WouldBlock => {}
            other => panic!("the server was contacted: {other:?}"),
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn nothing_is_contacted_while_all_sync_is_off() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let server = Silent::on(&world);
    let app = EngineApp::new(&world.data, &world.pc.root, |settings| {
        settings.sync_idle_secs = 1;
    });
    let head = world.head();
    app.pause(true).await;

    // Start, a change and its timer, "Sync now", a ring, a look, and the run with no window.
    app.engine.start().await;
    app.save(&world.pc.root, "a.md", "changed\n").await;
    app.sync().await;
    app.engine.sync_all_now();
    app.engine.look_now(EngineApp::REPO);
    let looked = app.engine.look(EngineApp::REPO, &Look::new()).await;
    let ran = app.engine.run_waiting(StopFlag::new()).await;
    tokio::time::sleep(Duration::from_millis(2500)).await;

    server.assert_nobody_came();
    assert_eq!(looked, Looked::Skipped);
    assert_eq!(ran, RunAnswer::Done);
    assert_eq!(world.head(), head);
    assert!(app.unsent().is_some(), "the change lost its mark");
    let repo = app.repos.get(EngineApp::REPO).await.unwrap();
    assert!(repo.settings.sync_on);
}

#[tokio::test(flavor = "multi_thread")]
async fn what_changed_meanwhile_is_sent_when_it_is_on_again() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    app.started().await;
    app.pause(true).await;
    app.save(&world.pc.root, "new.md", "new\n").await;

    app.pause(false).await;

    world.wait_for("new.md").await;
}

#[tokio::test]
async fn a_leave_asks_the_system_for_no_time() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    app.started().await;
    app.pause(true).await;
    app.save(&world.pc.root, "a.md", "changed\n").await;

    app.engine.leave();

    assert_eq!(app.time_calls(), Vec::<String>::new());
}

#[tokio::test]
async fn a_repo_that_is_off_with_the_device_has_no_trouble() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);
    for _ in 0..4 {
        app.sync().await;
    }
    let trouble = app.engine.trouble(EngineApp::REPO).await.unwrap();

    app.pause(true).await;

    assert_eq!(app.engine.trouble(EngineApp::REPO).await.unwrap(), None);
    assert!(app.engine.stuck().borrow().is_empty());
    assert!(app.calls().iter().any(|call| call.starts_with("unplan")));
    app.pause(false).await;
    // The trouble of before is still true.
    let after = app.engine.trouble(EngineApp::REPO).await.unwrap();
    assert_eq!(after.map(|now| now.kind), trouble.map(|then| then.kind));
}

#[tokio::test]
async fn an_answer_is_kept_and_sent_later() {
    let sandbox = Sandbox::new(false);
    let files: [(&str, &[u8]); 3] = [("a.md", b"a\n"), ("b.md", b"b\n"), ("c.md", b"c\n")];
    let mut world = World::new(&sandbox, &files);
    let app = EngineApp::new(&world.data, &world.pc.root, |settings| {
        settings.deletion_limit = 1;
    });
    app.sync().await;
    for gone in ["b.md", "c.md"] {
        std::fs::remove_file(world.pc.root.join(gone)).unwrap();
    }
    EngineApp::question(&app.sync().await);
    let remote = world.remote_tip();
    app.pause(true).await;

    let state = app.answer(DeletionAnswer::Remove).await;

    assert!(matches!(state, SyncState::Idle { .. }), "{state:?}");
    assert_eq!(world.remote_tip(), remote);
    app.pause(false).await;
    EngineApp::idle(&app.sync().await);
    world.phone.sync();
    assert!(!world.phone.root.join("b.md").exists());
}
