use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::errors::SyncError;
use common::request::AddRepo;
use common::structs::sync::backend::{CloneWatch, Credentials, StopFlag};
use common::structs::{AppEvent, ClonePhase, CloneProgress, Repo, SyncState};
use common::traits::SyncBackend;
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::host::SyncHostType;
use folium_lib::services::sync::SyncBackendType;
use tokio::sync::broadcast::Receiver;

use super::git::http::web_server::WebServer;
use super::git::sandbox::Sandbox;

// The app of one device with an empty list.
struct Fresh {
    core: SyncCore,
    data: PathBuf,
}

impl Fresh {
    fn new(sandbox: &Sandbox) -> Self {
        let data = sandbox.path().join("data");
        let paths = AppPaths::new(data.clone(), sandbox.path().join("cache"));
        let core = SyncCore::new(
            paths,
            Arc::new(TokenStore::memory()),
            Arc::new(SyncHostType::None),
        );
        Self { core, data }
    }

    fn request(url: String, root: Option<&Path>, sync: bool) -> AddRepo {
        AddRepo::Clone {
            url,
            root: root.map(|root| root.to_string_lossy().into_owned()),
            token: None,
            clone_id: "one".to_string(),
            sync,
            waiting: None,
        }
    }

    // Many files that are much alike, so that the pack holds deltas.
    fn seed(sandbox: &Sandbox) {
        let shared = "A line that every note of this repo has.\n".repeat(40);
        let files: Vec<(String, String)> = (0..120)
            .map(|n| (format!("n{n}.md"), format!("{shared}{n}\n")))
            .collect();
        let files: Vec<(&str, &[u8])> = files
            .iter()
            .map(|(path, text)| (path.as_str(), text.as_bytes()))
            .collect();
        sandbox.seed(&files);
    }

    // A server that takes the connection and says nothing for a while.
    fn silent_server() -> WebServer {
        WebServer::answering(|_| {
            std::thread::sleep(Duration::from_secs(4));
            WebServer::reply("404 Not Found", "X-Test: 1", b"")
        })
    }

    fn heard(events: &mut Receiver<AppEvent>) -> Vec<CloneProgress> {
        std::iter::from_fn(|| events.try_recv().ok())
            .filter_map(|event| match event {
                AppEvent::CloneProgress(progress) => Some(progress),
                _ => None,
            })
            .collect()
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

    fn left_behind(folder: &Path) -> usize {
        fs::read_dir(folder).map_or(0, |entries| {
            entries
                .filter_map(Result::ok)
                .filter(|e| e.file_name().to_string_lossy().starts_with(".folium-clone"))
                .count()
        })
    }

    async fn state(&self, repo: &Repo, wanted: impl Fn(&SyncState) -> bool) {
        let started = Instant::now();
        loop {
            let state = self.core.sync.state(&repo.id).await.expect("state");
            if wanted(&state) {
                return;
            }
            assert!(started.elapsed() < Duration::from_secs(10), "{state:?}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

#[tokio::test]
async fn a_clone_tells_numbers_that_rise_to_the_end_of_each_phase() {
    let sandbox = Sandbox::new(false);
    Fresh::seed(&sandbox);
    let server = WebServer::git(sandbox.remote(), None);
    let app = Fresh::new(&sandbox);
    let mut events = app.core.events.subscribe();
    let root = sandbox.path().join("notes");

    app.core
        .repos
        .add(Fresh::request(server.url(), Some(&root), false))
        .await
        .expect("clone");

    let heard = Fresh::heard(&mut events);
    assert_eq!(heard[0].phase, ClonePhase::Connecting);
    assert_eq!(heard[0].total, 0);
    for pair in heard.windows(2) {
        assert!(pair[0].phase <= pair[1].phase, "{heard:?}");
        if pair[0].phase == pair[1].phase {
            assert!(pair[0].done <= pair[1].done, "{heard:?}");
        }
    }
    for phase in [
        ClonePhase::Receiving,
        ClonePhase::Unpacking,
        ClonePhase::Writing,
    ] {
        let last = heard.iter().rfind(|p| p.phase == phase);
        let last = last.unwrap_or_else(|| panic!("no {phase:?} in {heard:?}"));
        assert!(last.total > 0 && last.done == last.total, "{last:?}");
    }
    let bytes = heard.iter().map(|p| p.bytes).max().unwrap();
    assert!(bytes > 0, "{heard:?}");
}

#[tokio::test]
async fn a_clone_event_holds_no_login() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let server = WebServer::git(sandbox.remote(), None);
    let app = Fresh::new(&sandbox);
    let mut events = app.core.events.subscribe();
    let host = server.url().replace("http://", "");
    let url = format!("http://someone:made-up-token@{host}");

    app.core
        .repos
        .add(Fresh::request(url, None, false))
        .await
        .expect("clone");

    let shown = format!("{:?}", Fresh::heard(&mut events));
    for secret in ["someone", "made-up-token", "127.0.0.1"] {
        assert!(!shown.contains(secret), "{shown}");
    }
}

#[tokio::test]
async fn a_canceled_clone_leaves_no_folder() {
    let sandbox = Sandbox::new(false);
    let server = Fresh::silent_server();
    let app = Fresh::new(&sandbox);
    let mut events = app.core.events.subscribe();
    let repos = app.core.repos.clone();
    let url = server.url();
    let running = tokio::spawn(async move { repos.add(Fresh::request(url, None, true)).await });
    Fresh::began(&mut events).await;

    let started = Instant::now();
    app.core.repos.cancel_clone("one");
    assert!(running.await.unwrap().is_err());

    assert!(started.elapsed() < Duration::from_secs(2));
    assert!(app.core.repos.list().await.unwrap().is_empty());
    let own = app.data.join("repos");
    let left = fs::read_dir(&own).map_or(0, |entries| entries.count());
    assert_eq!(left, 0, "{own:?}");
}

#[test]
fn a_clone_stopped_in_any_phase_leaves_no_folder() {
    let sandbox = Sandbox::new(false);
    Fresh::seed(&sandbox);
    let server = WebServer::git(sandbox.remote(), None);
    let there = sandbox.path().join("there");
    fs::create_dir(&there).unwrap();

    for (name, phase) in [
        ("receiving", ClonePhase::Receiving),
        ("writing", ClonePhase::Writing),
        ("there", ClonePhase::Writing),
    ] {
        let root = sandbox.path().join(name);
        let stop = StopFlag::new();
        let ends = stop.clone();
        let watch = CloneWatch::new(stop, move |step| {
            if step.phase == phase {
                ends.stop();
            }
        });
        let cloned =
            SyncBackendType::clone_watched(&server.url(), &root, Credentials::default(), watch);

        assert!(matches!(cloned, Err(SyncError::Stopped)), "{name}");
        if name == "there" {
            assert_eq!(fs::read_dir(&root).unwrap().count(), 0, "{name}");
        } else {
            assert!(!root.exists(), "{name}");
        }
        // A call that was left behind clears its own folder when it ends.
        let started = Instant::now();
        while Fresh::left_behind(sandbox.path()) > 0 {
            assert!(started.elapsed() < Duration::from_secs(10), "{name}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

#[tokio::test]
async fn a_failed_clone_adds_nothing_and_can_be_tried_again() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let server = WebServer::git(sandbox.remote(), None);
    let app = Fresh::new(&sandbox);
    let root = sandbox.path().join("notes");
    let nowhere = "http://127.0.0.1:1/r.git".to_string();

    let failed = app
        .core
        .repos
        .add(Fresh::request(nowhere.clone(), Some(&root), false))
        .await;
    assert!(failed.is_err());
    assert!(app.core.repos.list().await.unwrap().is_empty());
    assert!(!root.exists());
    assert!(
        app.core
            .repos
            .add(Fresh::request(nowhere, None, false))
            .await
            .is_err()
    );
    assert_eq!(fs::read_dir(app.data.join("repos")).unwrap().count(), 0);

    app.core
        .repos
        .add(Fresh::request(server.url(), Some(&root), false))
        .await
        .expect("the folder is free again");
}

#[tokio::test]
async fn another_repo_can_change_while_a_clone_runs() {
    let sandbox = Sandbox::new(false);
    let server = Fresh::silent_server();
    let app = Fresh::new(&sandbox);
    let other = app
        .core
        .repos
        .add(AddRepo::New {
            root: None,
            name: None,
            dye: None,
            icon: None,
        })
        .await
        .expect("a repo");
    let mut events = app.core.events.subscribe();
    let root = sandbox.path().join("slow");
    let request = Fresh::request(server.url(), Some(&root), false);
    let repos = app.core.repos.clone();
    let running = tokio::spawn(async move { repos.add(request).await });
    Fresh::began(&mut events).await;

    let changed = tokio::time::timeout(
        Duration::from_secs(1),
        app.core
            .repos
            .update(&other.id, "Garden".to_string(), other.settings.clone()),
    )
    .await;
    assert_eq!(changed.expect("the list is held").unwrap().name, "Garden");
    // The folder of the running clone is taken.
    let second = app
        .core
        .repos
        .add(AddRepo::New {
            root: Some(root.to_string_lossy().into_owned()),
            name: None,
            dye: None,
            icon: None,
        })
        .await;
    assert!(second.is_err());

    app.core.repos.cancel_clone("one");
    assert!(running.await.unwrap().is_err());
}

#[tokio::test]
async fn the_switch_gives_a_cloned_repo_sync_on_and_its_branch() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let app = Fresh::new(&sandbox);
    app.core.sync.start().await;

    let on = app
        .core
        .repos
        .add(Fresh::request(
            sandbox.remote_url(),
            Some(&sandbox.path().join("on")),
            true,
        ))
        .await
        .expect("clone");
    assert!(on.settings.sync_on);
    assert_eq!(on.settings.sync_branch.as_deref(), Some("main"));
    assert_eq!(
        app.core.repos.get(&on.id).await.unwrap().settings,
        on.settings
    );
    // The first sync starts by itself.
    app.state(&on, |state| {
        matches!(state, SyncState::Idle { at_ms: Some(_), .. })
    })
    .await;

    let off = app
        .core
        .repos
        .add(Fresh::request(
            sandbox.remote_url(),
            Some(&sandbox.path().join("off")),
            false,
        ))
        .await
        .expect("clone");
    assert!(!off.settings.sync_on);
    assert_eq!(off.settings.sync_branch, None);
    app.core.shutdown.cancel();
}

#[tokio::test]
async fn a_start_removes_the_left_clone_folders_of_its_own_place_only() {
    let sandbox = Sandbox::new(false);
    let server = Fresh::silent_server();
    let app = Fresh::new(&sandbox);
    let own = app.data.join("repos");
    let ended = own.join("ended/.folium-clone-1");
    let kept = own.join("kept/Notes");
    // The folder of the person, which Folium cannot judge.
    let chosen = sandbox.path().join("mine/.folium-clone-2");
    for folder in [&ended, &kept, &chosen] {
        fs::create_dir_all(folder).unwrap();
        fs::write(folder.join("a"), "a").unwrap();
    }
    let mut events = app.core.events.subscribe();
    let repos = app.core.repos.clone();
    let url = server.url();
    let running = tokio::spawn(async move { repos.add(Fresh::request(url, None, false)).await });
    Fresh::began(&mut events).await;
    let live = fs::read_dir(&own)
        .unwrap()
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .find(|path| !path.ends_with("ended") && !path.ends_with("kept"))
        .expect("the folder of the clone")
        .join(".folium-clone-3");
    fs::create_dir_all(&live).unwrap();

    app.core.repos.sweep_clones().await;

    assert!(!own.join("ended").exists());
    assert!(kept.join("a").is_file());
    assert!(chosen.join("a").is_file());
    assert!(live.is_dir(), "a running clone lost its folder");
    app.core.repos.cancel_clone("one");
    assert!(running.await.unwrap().is_err());
}

#[test]
fn a_clone_writes_no_file_into_the_chosen_place_until_it_is_whole() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("beds/b.md", b"b\n")]);
    let server = WebServer::git(sandbox.remote(), None);
    // What a crash left beside the chosen place.
    let left = sandbox.path().join(".folium-clone-left");
    fs::create_dir(&left).unwrap();
    fs::write(left.join("mine.md"), "mine").unwrap();
    let root = sandbox.path().join("notes");
    fs::create_dir(&root).unwrap();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let (record, place) = (seen.clone(), root.clone());
    let watch = CloneWatch::new(StopFlag::new(), move |step| {
        if step.phase == ClonePhase::Writing {
            let found = fs::read_dir(&place).map_or(0, |entries| entries.count());
            record.lock().unwrap().push(found);
        }
    });

    SyncBackendType::clone_watched(&server.url(), &root, Credentials::default(), watch)
        .expect("clone");

    let seen = seen.lock().unwrap();
    assert!(!seen.is_empty());
    assert!(seen.iter().all(|found| *found == 0), "{seen:?}");
    assert!(root.join(".git").is_dir());
    assert!(root.join("beds/b.md").is_file());
    assert!(left.join("mine.md").is_file());
    assert_eq!(Fresh::left_behind(sandbox.path()), 1);
}

#[test]
fn a_file_put_into_the_chosen_folder_during_a_clone_stays() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let server = WebServer::git(sandbox.remote(), None);

    for canceled in [true, false] {
        let root = sandbox.path().join(format!("notes-{canceled}"));
        fs::create_dir(&root).unwrap();
        let stop = StopFlag::new();
        let (ends, place) = (stop.clone(), root.clone());
        let watch = CloneWatch::new(stop, move |step| {
            if step.phase == ClonePhase::Writing {
                fs::create_dir_all(&place).unwrap();
                fs::write(place.join("mine.md"), "mine").unwrap();
                if canceled {
                    ends.stop();
                }
            }
        });

        let cloned =
            SyncBackendType::clone_watched(&server.url(), &root, Credentials::default(), watch);

        assert!(cloned.is_err(), "{canceled}");
        assert_eq!(fs::read_to_string(root.join("mine.md")).unwrap(), "mine");
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1, "{canceled}");
        assert_eq!(Fresh::left_behind(sandbox.path()), 0, "{canceled}");
    }
}

#[cfg(windows)]
#[test]
fn a_chosen_folder_that_is_a_link_stays_a_link() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let server = WebServer::git(sandbox.remote(), None);
    let target = sandbox.path().join("elsewhere");
    let root = sandbox.path().join("notes");
    fs::create_dir(&target).unwrap();
    let made = std::process::Command::new("cmd")
        .args(["/c", "mklink", "/J"])
        .arg(&root)
        .arg(&target)
        .output()
        .unwrap();
    assert!(made.status.success(), "{made:?}");

    SyncBackendType::clone_watched(
        &server.url(),
        &root,
        Credentials::default(),
        CloneWatch::silent(),
    )
    .expect("clone");

    assert!(fs::symlink_metadata(&root).unwrap().is_symlink());
    assert!(target.join("a.md").is_file());
}

#[tokio::test]
async fn a_name_of_a_folder_that_is_not_whole_yet_is_refused() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let server = WebServer::git(sandbox.remote(), None);
    let app = Fresh::new(&sandbox);
    let root = sandbox.path().join(".Folium-Clone-mine");
    fs::create_dir(&root).unwrap();
    let chosen = root.to_string_lossy().into_owned();

    for request in [
        AddRepo::Open {
            root: chosen.clone(),
            sync: false,
            make: false,
        },
        AddRepo::New {
            root: Some(chosen),
            name: None,
            dye: None,
            icon: None,
        },
        Fresh::request(server.url(), Some(&root), false),
    ] {
        assert!(app.core.repos.add(request).await.is_err());
    }
    // A name out of the address is not taken over.
    let url = format!("{}/.folium-clone-x.git", sandbox.path().to_string_lossy());
    fs::rename(sandbox.remote(), &url).unwrap();
    let repo = app
        .core
        .repos
        .add(Fresh::request(url, None, false))
        .await
        .expect("clone");

    assert_eq!(repo.name, "Notes");
}

#[tokio::test]
async fn a_cancel_that_comes_after_the_files_still_adds_no_repo() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("beds/b.md", b"b\n")]);
    let server = WebServer::git(sandbox.remote(), None);
    let app = Fresh::new(&sandbox);
    let mut events = app.core.events.subscribe();
    let root = sandbox.path().join("notes");
    let request = Fresh::request(server.url(), Some(&root), false);
    let repos = app.core.repos.clone();
    let running = tokio::spawn(async move { repos.add(request).await });
    Fresh::began(&mut events).await;
    let held = app.core.repos.pause_list().await;
    let started = Instant::now();
    while !root.join("beds/b.md").is_file() {
        assert!(started.elapsed() < Duration::from_secs(10), "no clone");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    fs::write(root.join("mine.md"), "mine").unwrap();

    app.core.repos.cancel_clone("one");
    drop(held);

    assert!(running.await.unwrap().is_err());
    assert!(app.core.repos.list().await.unwrap().is_empty());
    assert_eq!(fs::read_to_string(root.join("mine.md")).unwrap(), "mine");
    assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
}

#[tokio::test]
async fn a_failed_clone_says_what_to_do() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let locked = WebServer::git(sandbox.remote(), Some("Basic never"));
    let nothing = WebServer::status("404 Not Found");
    let app = Fresh::new(&sandbox);
    let with_login = locked.url().replace("//", "//someone:made-up-token@");
    let full = sandbox.path().join("full");
    fs::create_dir(&full).unwrap();
    fs::write(full.join("a"), "a").unwrap();

    for (url, root, token, wanted) in [
        (
            locked.url(),
            None,
            Some("made-up-token"),
            "The server refused the access token. Check the token and try again.",
        ),
        (
            with_login,
            None,
            None,
            "The server refused the access token. Check the token and try again.",
        ),
        (
            locked.url(),
            None,
            None,
            "This repository needs an access token.",
        ),
        // A name alone in the address is no token.
        (
            locked.url().replace("//", "//someone@"),
            None,
            None,
            "This repository needs an access token.",
        ),
        (
            "http://127.0.0.1:1/r.git".to_string(),
            None,
            None,
            "The server did not answer. Check the address and your connection.",
        ),
        (
            nothing.url(),
            None,
            None,
            "There is no repository at this address, or the token cannot see it.",
        ),
        (locked.url(), Some(&full), None, "The folder is not empty."),
    ] {
        let mut request = Fresh::request(url, root.map(|root| root.as_path()), false);
        if let AddRepo::Clone { token: field, .. } = &mut request {
            *field = token.map(str::to_string);
        }

        let failed = app.core.repos.add(request).await.expect_err(wanted);

        assert_eq!(failed.to_string(), wanted);
    }
}
