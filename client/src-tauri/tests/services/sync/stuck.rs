use std::fs;

use folium_lib::services::sync::StuckRepo;

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;
use super::refusing::Refusing;
use super::unsent::{DEAD, Waiting};
use super::world::World;

const HOUR: u64 = 60 * 60 * 1000;

struct Stuck;

impl Stuck {
    fn names(app: &EngineApp) -> Vec<String> {
        let stuck = app.engine.stuck().borrow().clone();
        stuck.into_iter().map(|repo| repo.name).collect()
    }

    fn refuse(world: &World<'_>) {
        let url = format!("http://127.0.0.1:{}/r.git", Refusing::start());
        Waiting::remote(world, &url);
    }

    // As if the oldest change had waited for 25 hours more.
    fn a_day_passes(world: &World<'_>) {
        let file = world.data.join("sync/test.unsent.json");
        let mut mark: serde_json::Value =
            serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
        let since = mark["since_ms"].as_u64().unwrap();
        mark["since_ms"] = (since - 25 * HOUR).into();
        fs::write(file, mark.to_string()).unwrap();
    }

    async fn change(app: &EngineApp, name: &str, sync_on: bool) {
        let mut repo = app.repos.get(EngineApp::REPO).await.unwrap();
        repo.settings.sync_on = sync_on;
        app.repos
            .update(EngineApp::REPO, name.to_string(), repo.settings)
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn a_refused_login_stands_still_until_a_sync_works_again() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    assert!(Stuck::names(&app).is_empty());
    Stuck::refuse(&world);

    app.sync().await;
    let expected = StuckRepo {
        id: EngineApp::REPO.to_string(),
        name: "Test".to_string(),
    };
    assert_eq!(*app.engine.stuck().borrow(), [expected]);

    // A network that goes does not say that the login works.
    Waiting::remote(&world, DEAD);
    app.sync().await;
    assert_eq!(Stuck::names(&app), ["Test"]);

    Waiting::remote(&world, &sandbox.remote_url());
    EngineApp::idle(&app.sync().await);
    assert!(Stuck::names(&app).is_empty());
}

// The same age as for the notice of a phone.
#[tokio::test]
async fn a_change_that_waits_for_a_day_is_listed_also_without_network() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);
    app.sync().await;
    assert!(Stuck::names(&app).is_empty());

    Stuck::a_day_passes(&world);
    app.sync().await;

    assert_eq!(Stuck::names(&app), ["Test"]);
}

// A computer that slept: the change is old, and the sync that starts can still send it.
#[tokio::test]
async fn an_old_change_is_not_listed_while_its_sync_runs() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    EngineApp::idle(&app.sync().await);
    app.engine.listen();
    app.save(&world.pc.root, "a.md", "changed\n").await;
    Stuck::a_day_passes(&world);
    let stuck = app.engine.stuck();

    EngineApp::idle(&app.sync().await);

    assert!(!stuck.has_changed().unwrap());
    assert!(Stuck::names(&app).is_empty());
}

#[tokio::test]
async fn a_conflict_that_waits_stands_still() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\nb\n")]);
    let app = Waiting::app(&world).await;
    world.phone.write("a.md", "a\nphone\n");
    world.phone.sync();
    world.pc.write("a.md", "a\npc\n");

    app.sync().await;

    assert_eq!(Stuck::names(&app), ["Test"]);
}

#[tokio::test]
async fn the_name_follows_the_repo_and_sync_that_is_off_says_nothing() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    app.engine.start().await;
    Stuck::refuse(&world);
    app.sync().await;
    let mut stuck = app.engine.stuck();

    Stuck::change(&app, "Garden", true).await;
    let renamed = stuck.wait_for(|all| all.iter().any(|repo| repo.name == "Garden"));
    tokio::time::timeout(std::time::Duration::from_secs(10), renamed)
        .await
        .expect("the old name stays")
        .unwrap();

    Stuck::change(&app, "Garden", false).await;
    let gone = stuck.wait_for(Vec::is_empty);
    tokio::time::timeout(std::time::Duration::from_secs(10), gone)
        .await
        .expect("still listed")
        .unwrap();
}
