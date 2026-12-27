use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};

use common::structs::{AppEvent, SyncState, SyncTrouble, TroubleKind};
use folium_lib::services::sync::{HttpTransport, PlainHttp};
use tokio::sync::broadcast::Receiver;

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;
use super::many::Many;
use super::mover::{Mover, OTHER};
use super::refusing::Refusing;
use super::unsent::{DEAD, Waiting};
use super::world::World;

const HOUR: u64 = 60 * 60 * 1000;

struct Trouble;

impl Trouble {
    async fn of(app: &EngineApp) -> Option<SyncTrouble> {
        app.engine.trouble(EngineApp::REPO).await.unwrap()
    }

    async fn after_sync(app: &EngineApp) -> Option<SyncTrouble> {
        app.sync().await;
        Self::of(app).await
    }

    async fn is(app: &EngineApp, kind: TroubleKind, unsent: u32, reason: &str) {
        let expected = SyncTrouble {
            kind,
            unsent,
            reason: reason.to_string(),
        };
        assert_eq!(Self::after_sync(app).await, Some(expected));
    }

    fn refuse(world: &World<'_>) {
        let url = format!("http://127.0.0.1:{}/r.git", Refusing::start());
        Waiting::remote(world, &url);
    }

    fn now_ms() -> u64 {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        now.as_millis() as u64
    }

    fn waits_since(world: &World<'_>, since_ms: u64) {
        let file = world.data.join("sync/test.unsent.json");
        let bytes = fs::read(&file).unwrap();
        let mut mark: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        mark["since_ms"] = since_ms.into();
        fs::write(file, mark.to_string()).unwrap();
    }

    // What the page was told of trouble, in order, and how many syncs it saw.
    fn told(events: &mut Receiver<AppEvent>) -> (Vec<Option<TroubleKind>>, usize) {
        let (mut troubles, mut running) = (Vec::new(), 0);
        while let Ok(event) = events.try_recv() {
            match event {
                AppEvent::SyncTrouble(changed) => {
                    assert_eq!(changed.repo_id, EngineApp::REPO);
                    troubles.push(changed.trouble.map(|trouble| trouble.kind));
                }
                AppEvent::SyncState(changed) if changed.state == SyncState::Running => {
                    running += 1;
                }
                _ => {}
            }
        }
        (troubles, running)
    }
}

#[tokio::test]
async fn these_states_are_trouble() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let url = sandbox.remote_url();

    Trouble::refuse(&world);
    app.repos
        .set_token(EngineApp::REPO, Some("made-up".to_string()))
        .await
        .unwrap();
    let reason = "The server refused the token.";
    Trouble::is(&app, TroubleKind::Token, 1, reason).await;

    Waiting::remote(&world, &url);
    world.pc.git(&["checkout", "-q", "-b", "draft"]);
    let reason = EngineApp::paused(&app.sync().await);
    assert!(reason.contains("draft"), "{reason}");
    let trouble = Trouble::of(&app).await.unwrap();
    assert_eq!(
        (trouble.kind, trouble.reason),
        (TroubleKind::Paused, reason)
    );
    world.pc.git(&["checkout", "-q", "main"]);

    let home = sandbox.path().join("home/.gitconfig");
    fs::write(home, "[core]\n\tautocrlf = false\n").unwrap();
    world.pc.write("more.md", "more\n");
    let trouble = Trouble::after_sync(&app).await.unwrap();
    assert_eq!(trouble.kind, TroubleKind::Author);
    assert_eq!(trouble.reason, "Git needs a name for your changes.");
}

#[tokio::test]
async fn these_states_are_trouble_a_deletion_question() {
    let sandbox = Sandbox::new(false);
    let world = Many::world(&sandbox);
    let app = world.app();
    for name in &Many::names()[..20] {
        world.pc.remove(name);
    }

    let reason = "Many files were deleted. Sync waits for your answer.";
    Trouble::is(&app, TroubleKind::Deletions, 20, reason).await;
}

// Over the web client of the phones.
#[tokio::test]
async fn these_states_are_trouble_a_certificate() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    HttpTransport::install(PlainHttp::ThisDevice).unwrap();
    let app = Waiting::app(&world).await;
    let url = format!("https://127.0.0.1:{}/r.git", Waiting::untrusted());
    Waiting::remote(&world, &url);

    let reason = "The server's certificate is not trusted. Check the remote address, or the \
                  certificate of the server.";
    Trouble::is(&app, TroubleKind::Failed, 1, reason).await;
}

#[tokio::test]
async fn these_states_are_trouble_five_tries() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let nothing = sandbox.path().join("none");
    Waiting::remote(&world, &nothing.to_string_lossy().replace('\\', "/"));

    for tries in 1..=4 {
        assert_eq!(Trouble::after_sync(&app).await, None, "{tries}");
    }

    Trouble::is(&app, TroubleKind::Tries, 1, "Sync failed 5 times.").await;
}

#[tokio::test]
async fn these_states_are_trouble_a_day_without_the_server() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);

    Trouble::waits_since(&world, Trouble::now_ms() - 23 * HOUR);
    assert_eq!(Trouble::after_sync(&app).await, None);

    Trouble::waits_since(&world, Trouble::now_ms() - 24 * HOUR - 1000);
    let reason = "The oldest change waits for more than 24 hours.";
    Trouble::is(&app, TroubleKind::Old, 1, reason).await;
}

#[tokio::test]
async fn these_are_not_another_program_and_a_kept_conflict() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\nb\n")]);
    let app = Waiting::app(&world).await;
    let lock = world.pc.root.join(".git/index.lock");
    fs::write(&lock, "").unwrap();
    EngineApp::paused(&app.sync().await);
    assert_eq!(Trouble::of(&app).await, None);
    fs::remove_file(lock).unwrap();

    world.phone.write("a.md", "a\nphone\n");
    world.phone.sync();
    world.pc.write("a.md", "a\npc\n");
    let state = app.sync().await;
    assert!(matches!(state, SyncState::NeedsYou { .. }), "{state:?}");
    assert_eq!(Trouble::of(&app).await, None);
}

#[tokio::test]
async fn these_are_not_a_refused_push() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    OTHER
        .set((world.phone.root.clone(), sandbox.path().join("home")))
        .unwrap();
    app.engine.set_step_probe(Mover::move_remote);

    let state = app.sync().await;

    assert!(matches!(state, SyncState::Failed { .. }), "{state:?}");
    assert_eq!(Trouble::of(&app).await, None);
}

#[tokio::test]
async fn these_are_not_sync_that_is_off() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    world.pc.git(&["checkout", "-q", "-b", "draft"]);
    assert!(Trouble::after_sync(&app).await.is_some());

    let mut repo = app.repos.get(EngineApp::REPO).await.unwrap();
    repo.settings.sync_on = false;
    app.repos
        .update(EngineApp::REPO, repo.name, repo.settings)
        .await
        .unwrap();

    assert_eq!(Trouble::of(&app).await, None);
}

#[tokio::test]
async fn trouble_stays_while_the_next_sync_runs() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Trouble::refuse(&world);
    let mut events = app.events.subscribe();

    app.sync().await;
    app.sync().await;

    let told = Trouble::told(&mut events);
    assert_eq!(told, (vec![Some(TroubleKind::Token)], 2));
}

#[tokio::test]
async fn it_ends_with_a_good_sync() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Trouble::refuse(&world);
    app.sync().await;
    Waiting::remote(&world, &sandbox.remote_url());
    let mut events = app.events.subscribe();

    EngineApp::idle(&app.sync().await);

    assert_eq!(Trouble::told(&mut events), (vec![None], 1));
    assert_eq!(Trouble::of(&app).await, None);
}

#[tokio::test]
async fn a_clock_that_was_set_back_counts_from_now() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);
    let before = Trouble::now_ms();
    Trouble::waits_since(&world, before + 48 * HOUR);

    app.sync().await;

    let since = app.unsent().unwrap().since_ms;
    assert!((before..=Trouble::now_ms()).contains(&since), "{since}");
}

#[tokio::test]
async fn offline_tells_the_number_of_files() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);
    world.pc.write("a.md", "changed\n");
    world.pc.write("new.md", "new\n");

    let state = app.sync().await;

    assert!(
        matches!(state, SyncState::Offline { unsent: 3, .. }),
        "{state:?}"
    );
}

// The page can ask before the first sync of this start.
#[tokio::test]
async fn trouble_of_the_last_run_ends_for_a_page_that_read_it() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    let nothing = sandbox.path().join("none");
    Waiting::remote(&world, &nothing.to_string_lossy().replace('\\', "/"));
    for _ in 0..5 {
        app.sync().await;
    }
    drop(app);
    Waiting::remote(&world, &sandbox.remote_url());

    let app = EngineApp::open(&world.data);
    let read = Trouble::of(&app).await.map(|trouble| trouble.kind);
    assert_eq!(read, Some(TroubleKind::Tries));
    let mut events = app.events.subscribe();
    app.engine.start().await;
    EngineApp::idle(&app.sync().await);

    assert_eq!(Trouble::told(&mut events).0, vec![None]);
}
