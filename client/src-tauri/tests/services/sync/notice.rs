use std::fs;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use folium_lib::host::OpenRequest;

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;
use super::refusing::Refusing;
use super::unsent::{DEAD, Waiting};
use super::world::World;

const HOUR: u64 = 60 * 60 * 1000;
const DAY: u64 = 86_400_000;

struct Told;

impl Told {
    fn refuse(world: &World<'_>) {
        let url = format!("http://127.0.0.1:{}/r.git", Refusing::start());
        Waiting::remote(world, &url);
    }

    fn having(calls: &[String], start: &str) -> Vec<String> {
        let found = calls.iter().filter(|call| call.starts_with(start));
        found.cloned().collect()
    }

    fn shown(app: &EngineApp) -> Vec<String> {
        Self::having(&app.calls(), "show ")
    }

    // The place of the last such call.
    fn last(app: &EngineApp, start: &str) -> Option<usize> {
        app.calls().iter().rposition(|call| call.starts_with(start))
    }

    fn change_mark(world: &World<'_>, change: impl FnOnce(&mut serde_json::Value)) {
        let file = world.data.join("sync/test.unsent.json");
        let mut mark = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
        change(&mut mark);
        fs::write(file, mark.to_string()).unwrap();
    }

    // As if the whole wait had started 25 hours earlier.
    fn a_day_passes(world: &World<'_>) {
        Self::change_mark(world, |mark| {
            for time in ["since_ms", "planned_ms"] {
                let before = mark[time].as_u64().unwrap();
                mark[time] = before.saturating_sub(25 * HOUR).into();
            }
        });
    }

    fn now_ms() -> u64 {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        now.as_millis() as u64
    }

    async fn rename(app: &EngineApp, name: &str) {
        let repo = app.repos.get(EngineApp::REPO).await.unwrap();
        app.repos
            .update(EngineApp::REPO, name.to_string(), repo.settings)
            .await
            .unwrap();
    }

    // A notice is there, and then the window opens.
    async fn shown_then_opened(world: &World<'_>) -> EngineApp {
        let app = Waiting::app(world).await;
        Self::refuse(world);
        app.sync().await;
        assert_eq!(Self::shown(&app).len(), 1);
        Waiting::remote(world, DEAD);
        app.started().await;
        app
    }

    async fn goes(app: &EngineApp, before: usize) {
        let started = Instant::now();
        loop {
            let calls = app.calls();
            if ["clear test", "unplan test"]
                .iter()
                .all(|call| calls[before..].iter().any(|made| made == call))
            {
                return;
            }
            assert!(started.elapsed() < Duration::from_secs(5), "{calls:?}");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }
}

#[tokio::test]
async fn the_text_names_the_repo_and_the_number() {
    for (files, text) in [
        (0, "Garden is not syncing."),
        (1, "Garden is not syncing. 1 change is only on this phone."),
        (
            3,
            "Garden is not syncing. 3 changes are only on this phone.",
        ),
    ] {
        let sandbox = Sandbox::new(false);
        let world = World::new(&sandbox, &[("a.md", b"a\n")]);
        let app = Waiting::app(&world).await;
        Told::rename(&app, "Garden").await;
        Told::change_mark(&world, |mark| mark["files"] = files.into());

        app.engine.leave();

        let plans = Told::having(&app.calls(), "plan ");
        let last = plans.last().unwrap();
        assert!(last.ends_with(&format!(": {text}")), "{last}");
    }
}

// The server, the token and the note all have a name that a lock screen must not show.
#[tokio::test]
async fn the_text_holds_no_secret() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    app.repos
        .set_token(EngineApp::REPO, Some("made-up-token".to_string()))
        .await
        .unwrap();
    Told::refuse(&world);

    app.sync().await;

    let text = "show test: Test is not syncing. 1 change is only on this phone.";
    assert_eq!(Told::shown(&app), [text]);
}

#[tokio::test]
async fn one_for_each_problem() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Told::refuse(&world);

    for _ in 0..3 {
        app.sync().await;
    }
    assert_eq!(Told::shown(&app).len(), 1);

    world.pc.git(&["checkout", "-q", "-b", "draft"]);
    app.sync().await;
    app.sync().await;
    assert_eq!(Told::shown(&app).len(), 2);
    assert_eq!(Told::last(&app, "clear "), None);

    world.pc.git(&["checkout", "-q", "main"]);
    Waiting::remote(&world, &sandbox.remote_url());
    EngineApp::idle(&app.sync().await);
    assert!(Told::last(&app, "clear test") > Told::last(&app, "show "));
}

#[tokio::test]
async fn one_for_each_problem_also_after_a_restart() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Told::refuse(&world);
    app.sync().await;
    assert_eq!(Told::shown(&app).len(), 1);
    drop(app);

    let app = EngineApp::open(&world.data);
    app.sync().await;

    assert!(Told::shown(&app).is_empty());
}

#[tokio::test]
async fn offline_shows_nothing() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);

    app.sync().await;

    assert!(Told::shown(&app).is_empty());
}

#[tokio::test]
async fn leaving_plans_the_24_hours() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);
    app.started().await;
    let before = app.calls().len();

    app.engine.leave();

    let at_ms = app.unsent().unwrap().since_ms + DAY;
    let plan = format!("plan test {at_ms}: Test is not syncing. 1 change is only on this phone.");
    let calls = app.calls().split_off(before);
    assert_eq!(Told::having(&calls, "plan "), [plan]);

    Waiting::remote(&world, &sandbox.remote_url());
    app.engine.sync_now(EngineApp::REPO).await.unwrap();
    assert_eq!(app.unsent(), None);
    assert!(Told::last(&app, "unplan test") > Told::last(&app, "plan "));
}

#[tokio::test]
async fn a_change_that_is_a_day_old_is_told_one_time() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);
    let old = Told::now_ms() - 25 * HOUR;
    Told::change_mark(&world, |mark| mark["since_ms"] = old.into());

    app.engine.leave();
    assert_eq!(Told::shown(&app).len(), 1);

    app.sync().await;
    app.engine.came_back();
    app.engine.leave();
    assert_eq!(Told::shown(&app).len(), 1);
}

// The system showed the planned notice while Folium was away.
#[tokio::test]
async fn a_planned_notice_that_came_is_not_shown_again() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    app.engine.leave();
    Told::a_day_passes(&world);

    app.engine.came_back();
    app.engine.leave();

    assert!(Told::shown(&app).is_empty());
}

#[tokio::test]
async fn a_planned_notice_that_came_is_not_shown_again_by_a_later_try() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);
    app.sync().await;
    assert!(Told::last(&app, "plan ").is_some());
    Told::a_day_passes(&world);

    app.sync().await;
    app.engine.leave();

    assert!(Told::shown(&app).is_empty());
}

#[tokio::test]
async fn a_problem_that_was_told_is_not_planned() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    Waiting::remote(&world, DEAD);
    app.sync().await;
    assert!(Told::last(&app, "plan ").is_some());

    Told::refuse(&world);
    app.sync().await;
    app.engine.leave();

    assert_eq!(Told::shown(&app).len(), 1);
    assert!(Told::last(&app, "unplan ") > Told::last(&app, "plan "));
}

#[tokio::test]
async fn nothing_shows_while_folium_is_open() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Waiting::app(&world).await;
    app.engine.leave();

    app.engine.came_back();
    assert!(Told::last(&app, "unplan test") > Told::last(&app, "plan "));

    let before = app.calls().len();
    Told::refuse(&world);
    app.sync().await;
    let trouble = app.engine.trouble(EngineApp::REPO).await.unwrap();
    assert!(trouble.is_some());
    assert_eq!(app.calls().len(), before);
}

#[tokio::test]
async fn a_repo_that_goes_takes_its_notice_along() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Told::shown_then_opened(&world).await;
    let before = app.calls().len();

    app.repos.remove(EngineApp::REPO).await.unwrap();

    Told::goes(&app, before).await;
}

#[tokio::test]
async fn a_repo_whose_sync_goes_off_takes_its_notice_along() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = Told::shown_then_opened(&world).await;
    let before = app.calls().len();

    let mut repo = app.repos.get(EngineApp::REPO).await.unwrap();
    repo.settings.sync_on = false;
    app.repos
        .update(EngineApp::REPO, repo.name, repo.settings)
        .await
        .unwrap();

    Told::goes(&app, before).await;
}

#[tokio::test]
async fn a_strange_repo_id_opens_nothing() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    assert_eq!(OpenRequest::take(&app.repos).await.unwrap(), None);

    OpenRequest::put("nobody".to_string());
    assert_eq!(OpenRequest::take(&app.repos).await.unwrap(), None);

    OpenRequest::put(EngineApp::REPO.to_string());
    let taken = OpenRequest::take(&app.repos).await.unwrap();
    assert_eq!(taken.as_deref(), Some(EngineApp::REPO));
    assert_eq!(OpenRequest::take(&app.repos).await.unwrap(), None);
}
