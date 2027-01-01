use std::net::TcpListener;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use std::{fs, thread};

use common::request::AddRepo;
use common::structs::{
    AppEvent, ChangeSource, ConflictAnswer, DeletionAnswer, NoteChange, RepoChanged, RepoPath,
    SyncState, TextChange,
};
use git2::ConfigLevel;

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;
use super::kill::{KILL_AT, Kill};
use super::many::Many;
use super::mover::{Mover, OTHER};
use super::refusing::Refusing;
use super::world::World;

#[tokio::test]
async fn sync_off_makes_no_commit() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = EngineApp::new(&world.data, &world.pc.root, |s| s.sync_on = false);
    world.pc.write("a.md", "changed\n");
    let head = world.head();
    let inside = fs::read_dir(world.pc.root.join(".git")).unwrap().count();

    app.engine.start().await;
    assert_eq!(app.sync().await, SyncState::Off);
    assert_eq!(app.answer(DeletionAnswer::Keep).await, SyncState::Off);
    tokio::time::sleep(Duration::from_millis(300)).await;
    app.engine.stop().await;

    assert_eq!(world.head(), head);
    assert_eq!(
        fs::read_dir(world.pc.root.join(".git")).unwrap().count(),
        inside
    );
}

#[tokio::test]
async fn a_new_repo_with_no_address_has_sync_on() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    let root = sandbox.path().join("new");

    let repo = app
        .repos
        .add(AddRepo::New {
            root: Some(root.to_string_lossy().into_owned()),
            name: None,
            dye: None,
            icon: None,
        })
        .await
        .unwrap();

    assert!(repo.settings.sync_on);
    assert_ne!(app.engine.state(&repo.id).await.unwrap(), SyncState::Off);
}

#[tokio::test]
async fn a_change_reaches_the_other_device() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    world.pc.write("new.md", "from the pc\n");
    world.phone.write("phone.md", "from the phone\n");
    world.phone.sync();
    let mut events = app.events.subscribe();

    EngineApp::idle(&app.sync().await);
    world.phone.sync();

    assert_eq!(world.phone.text("new.md"), "from the pc\n");
    assert_eq!(world.pc.text("phone.md"), "from the phone\n");
    let mut announced = Vec::new();
    while let Ok(event) = events.try_recv() {
        if let AppEvent::RepoChanged(changed) = event
            && changed.source == ChangeSource::Sync
        {
            announced.extend(changed.paths);
        }
    }
    assert_eq!(announced, ["phone.md"]);
}

#[tokio::test]
async fn twenty_deletions_stop_before_the_commit() {
    let sandbox = Sandbox::new(false);
    let world = Many::world(&sandbox);
    let app = world.app();
    let head = world.head();
    for name in &Many::names()[..20] {
        world.pc.remove(name);
    }

    let question = EngineApp::question(&app.sync().await);

    assert!(!question.incoming);
    assert_eq!((question.count, question.still_on_disk), (20, 0));
    assert_eq!(question.folders.len(), 1);
    assert_eq!(
        (
            question.folders[0].folder.as_str(),
            question.folders[0].count
        ),
        ("Books", 20)
    );
    assert_eq!(world.head(), head);
    assert!(world.remote_tip().starts_with(&head));

    // Nineteen are left, so it goes on without an answer.
    world.pc.write("Books/n00.md", "note number 0\n");
    EngineApp::idle(&app.sync().await);
    assert_ne!(world.head(), head);
}

#[tokio::test]
async fn twenty_incoming_deletions_stop_before_the_merge() {
    let sandbox = Sandbox::new(false);
    let mut world = Many::world(&sandbox);
    let app = world.app();
    for name in &Many::names()[..20] {
        world.phone.remove(name);
    }
    world.phone.sync();

    let question = EngineApp::question(&app.sync().await);

    assert!(question.incoming);
    assert_eq!(question.count, 20);
    assert!(world.pc.exists("Books/n00.md"));
    assert_eq!(app.answer(DeletionAnswer::Later).await, app.state().await);
    assert!(world.pc.exists("Books/n00.md"));

    EngineApp::idle(&app.answer(DeletionAnswer::Remove).await);
    assert!(!world.pc.exists("Books/n00.md"));
}

#[tokio::test]
async fn a_rename_of_forty_files_passes() {
    let sandbox = Sandbox::new(false);
    let mut world = Many::world(&sandbox);
    let app = world.app();
    fs::create_dir_all(world.pc.root.join("Moved")).unwrap();
    for name in Many::names() {
        let to = format!("Moved/{}", name.rsplit('/').next().unwrap());
        fs::rename(world.pc.root.join(&name), world.pc.root.join(to)).unwrap();
    }

    EngineApp::idle(&app.sync().await);
    world.phone.sync();

    assert!(world.phone.exists("Moved/n39.md"));
}

#[tokio::test]
async fn missing_root_is_not_a_deletion() {
    let sandbox = Sandbox::new(false);
    let world = Many::world(&sandbox);
    // A clone that no open handle holds, so its folder can move.
    let url = sandbox.remote_url();
    sandbox.git(sandbox.path(), &["clone", "-q", &url, "disk"]);
    let root = sandbox.path().join("disk");
    let app = EngineApp::new(&world.data, &root, |_| {});
    let tip = world.remote_tip();
    let away = sandbox.path().join("away");
    fs::rename(&root, &away).unwrap();

    let gone = EngineApp::paused(&app.sync().await);
    assert!(gone.contains("not there"), "{gone}");
    assert!(!root.exists());

    fs::create_dir(&root).unwrap();
    EngineApp::paused(&app.sync().await);
    assert_eq!(fs::read_dir(&root).unwrap().count(), 0);

    fs::remove_dir(&root).unwrap();
    fs::rename(&away, &root).unwrap();
    for entry in fs::read_dir(&root).unwrap() {
        let path = entry.unwrap().path();
        if path.file_name().unwrap() != ".git" {
            fs::remove_dir_all(&path).unwrap();
        }
    }
    let bare = EngineApp::paused(&app.sync().await);
    assert!(bare.contains("no files"), "{bare}");
    assert_eq!(world.remote_tip(), tip);
}

#[tokio::test]
async fn an_answer_is_for_the_files_that_were_shown() {
    let sandbox = Sandbox::new(false);
    let world = Many::world(&sandbox);
    let app = world.app();
    let names = Many::names();
    let head = world.head();
    for name in &names[..20] {
        world.pc.remove(name);
    }
    assert_eq!(EngineApp::question(&app.sync().await).count, 20);
    for name in &names[20..25] {
        world.pc.remove(name);
    }
    // The shown question stays until it is answered.
    assert_eq!(EngineApp::question(&app.sync().await).count, 20);

    let again = EngineApp::question(&app.answer(DeletionAnswer::Remove).await);

    assert_eq!(again.count, 25);
    assert_eq!(world.head(), head);
    EngineApp::idle(&app.answer(DeletionAnswer::Remove).await);
    assert_ne!(world.head(), head);
    assert!(world.remote_tip().starts_with(&world.head()));
}

#[tokio::test]
async fn a_question_lives_past_a_restart() {
    let sandbox = Sandbox::new(false);
    let world = Many::world(&sandbox);
    let app = world.app();
    for name in &Many::names()[..20] {
        world.pc.remove(name);
    }
    let asked = app.sync().await;
    drop(app);

    let app = EngineApp::open(&world.data);

    assert_eq!(app.state().await, asked);
}

#[tokio::test]
async fn keep_puts_deleted_files_back() {
    let sandbox = Sandbox::new(false);
    let world = Many::world(&sandbox);
    let app = world.app();
    let tip = world.remote_tip();
    for name in &Many::names()[..20] {
        world.pc.remove(name);
    }
    app.sync().await;

    EngineApp::idle(&app.answer(DeletionAnswer::Keep).await);

    assert_eq!(world.pc.text("Books/n07.md"), "note number 7\n");
    assert_eq!(world.remote_tip(), tip);
    assert_eq!(world.pc.status(), "");
}

#[tokio::test]
async fn keep_holds_on_to_files_that_the_remote_deleted() {
    let sandbox = Sandbox::new(false);
    let mut world = Many::world(&sandbox);
    let app = world.app();
    for name in &Many::names()[..20] {
        world.phone.remove(name);
    }
    world.phone.sync();
    app.sync().await;

    EngineApp::idle(&app.answer(DeletionAnswer::Keep).await);
    world.phone.sync();

    assert_eq!(world.pc.text("Books/n07.md"), "note number 7\n");
    assert_eq!(world.phone.text("Books/n07.md"), "note number 7\n");
    assert_eq!(world.pc.status(), "");
}

#[tokio::test]
async fn deletions_that_another_program_committed_are_asked_about() {
    let sandbox = Sandbox::new(false);
    let mut world = Many::world(&sandbox);
    let app = world.app();
    let tip = world.remote_tip();
    // The files stay on disk, leave git, and an ignore rule hides them.
    world.pc.write(".gitignore", "*.tmp\nBooks/\n");
    world.pc.git(&["rm", "-r", "-q", "--cached", "Books"]);
    world.pc.git(&["add", ".gitignore"]);
    world.pc.git(&["commit", "-q", "-m", "tidy"]);

    let question = EngineApp::question(&app.sync().await);

    assert_eq!((question.count, question.still_on_disk), (30, 30));
    let rule = question.rule.expect("rule");
    assert_eq!(
        (rule.file.as_str(), rule.line, rule.pattern.as_str()),
        (".gitignore", 2, "Books/")
    );
    assert_eq!(world.remote_tip(), tip);

    EngineApp::idle(&app.answer(DeletionAnswer::Keep).await);
    world.phone.sync();

    assert_eq!(world.phone.text("Books/n07.md"), "note number 7\n");
    assert!(world.pc.text(".gitignore").contains("Books/"));
    assert_eq!(world.pc.status(), "");
}

#[tokio::test]
async fn another_branch_pauses_and_a_detached_head_too() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    world.pc.git(&["checkout", "-q", "-b", "draft"]);
    world.pc.write("a.md", "changed\n");
    let head = world.head();

    let other = EngineApp::paused(&app.sync().await);
    assert!(other.contains("draft") && other.contains("main"), "{other}");
    world.pc.git(&["checkout", "-q", "--detach"]);
    let detached = EngineApp::paused(&app.sync().await);
    assert!(detached.contains("main"), "{detached}");

    assert_eq!(world.head(), head);
}

#[tokio::test]
async fn a_lock_or_a_merge_of_another_program_is_waited_for() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    let lock = world.pc.root.join(".git/index.lock");
    world.pc.write("a.md", "changed\n");
    let head = world.head();
    fs::write(&lock, "").unwrap();
    let old = std::time::SystemTime::now() - Duration::from_secs(86_400);
    fs::File::options()
        .write(true)
        .open(&lock)
        .unwrap()
        .set_modified(old)
        .unwrap();

    let busy = EngineApp::paused(&app.sync().await);
    assert!(busy.contains("Another program"), "{busy}");
    assert!(lock.exists());
    fs::remove_file(&lock).unwrap();

    fs::write(world.pc.root.join(".git/MERGE_HEAD"), format!("{head}\n")).unwrap();
    let merge = EngineApp::paused(&app.sync().await);
    assert!(merge.contains("merge"), "{merge}");
    assert_eq!(world.head(), head);

    fs::remove_file(world.pc.root.join(".git/MERGE_HEAD")).unwrap();
    EngineApp::idle(&app.sync().await);
}

#[tokio::test]
async fn no_network_is_offline() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    world
        .pc
        .git(&["remote", "set-url", "origin", "http://127.0.0.1:1/r.git"]);
    world.pc.write("a.md", "changed\n");

    let state = app.sync().await;

    assert!(matches!(state, SyncState::Offline { .. }), "{state:?}");
    // The commit does not wait for the network.
    assert_eq!(world.pc.status(), "");
}

#[tokio::test]
async fn a_wrong_token_asks_for_a_new_one() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    let url = format!("http://127.0.0.1:{}/r.git", Refusing::start());
    world.pc.git(&["remote", "set-url", "origin", &url]);
    app.repos
        .set_token(EngineApp::REPO, Some("made-up".to_string()))
        .await
        .unwrap();

    let state = app.sync().await;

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

#[tokio::test]
async fn a_push_that_is_refused_three_times_fails() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    OTHER
        .set((world.phone.root.clone(), sandbox.path().join("home")))
        .unwrap();
    app.engine.set_step_probe(Mover::move_remote);
    world.pc.write("a.md", "changed\n");

    let state = app.sync().await;

    let SyncState::Failed {
        message,
        needs_token: false,
    } = state
    else {
        panic!("{state:?}");
    };
    assert!(message.contains("Sync now"), "{message}");
}

#[tokio::test]
async fn each_answer_to_a_conflict_keeps_the_other_text_in_the_trash() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(
        &sandbox,
        &[
            ("mine.md", b"a\nb\n"),
            ("other.md", b"a\nb\n"),
            ("both.md", b"a\nb\n"),
        ],
    );
    let app = world.app();
    for name in ["mine.md", "other.md", "both.md"] {
        world.phone.write(name, "a\nphone\n");
        world.pc.write(name, "a\npc\n");
    }
    world.phone.sync();

    let SyncState::NeedsYou { conflicts, .. } = app.sync().await else {
        panic!("no conflict");
    };
    assert_eq!(conflicts.len(), 3);
    let copy = |path: &str| {
        conflicts
            .iter()
            .find(|c| c.path == path)
            .unwrap()
            .other_path
            .clone()
    };
    drop(app);
    let app = EngineApp::open(&world.data);
    assert!(matches!(app.state().await, SyncState::NeedsYou { .. }));

    app.resolve("mine.md", ConflictAnswer::Mine).await;
    app.resolve("other.md", ConflictAnswer::Other).await;
    let state = app.resolve("both.md", ConflictAnswer::Both).await;

    assert!(!matches!(state, SyncState::NeedsYou { .. }), "{state:?}");
    assert_eq!(world.pc.text("mine.md"), "a\npc\n");
    assert_eq!(world.pc.text("other.md"), "a\nphone\n");
    assert_eq!(world.pc.text("both.md"), "a\npc\nphone\n");
    for path in ["mine.md", "other.md", "both.md"] {
        assert!(!world.pc.exists(&copy(path)));
    }
    let mut trashed = vec![copy("mine.md"), "other.md".to_string(), copy("both.md")];
    trashed.sort();
    assert_eq!(app.trashed().await, trashed);
}

// The page does not open a text file over 5 MB. The answer of the person joins it all the same.
#[tokio::test]
async fn keep_both_joins_a_text_file_over_the_limit_of_the_page() {
    let sandbox = Sandbox::new(false);
    let head = format!("{}\n", "a".repeat(5 * 1024 * 1024));
    let start = format!("{head}b\n");
    let mut world = World::new(&sandbox, &[("plan.py", start.as_bytes())]);
    let app = world.app();
    world.phone.write("plan.py", format!("{head}phone\n"));
    world.pc.write("plan.py", format!("{head}pc\n"));
    world.phone.sync();
    assert!(matches!(app.sync().await, SyncState::NeedsYou { .. }));
    drop(app);
    let app = EngineApp::open(&world.data);

    let state = app.resolve("plan.py", ConflictAnswer::Both).await;

    assert!(!matches!(state, SyncState::NeedsYou { .. }), "{state:?}");
    assert!(world.pc.text("plan.py") == format!("{head}pc\nphone\n"));
}

#[tokio::test]
async fn a_missing_author_is_asked_for() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    fs::write(
        sandbox.path().join("home/.gitconfig"),
        "[core]\n\tautocrlf = false\n",
    )
    .unwrap();
    world.pc.write("a.md", "changed\n");

    let state = app.sync().await;
    assert!(
        matches!(
            state,
            SyncState::NeedsYou {
                author_missing: true,
                ..
            }
        ),
        "{state:?}"
    );

    let mut settings = app.repos.app_settings().await.unwrap();
    settings.author_name = Some("A".to_string());
    settings.author_email = Some("a@example.invalid".to_string());
    app.repos.set_app_settings(settings).await.unwrap();
    EngineApp::idle(&app.sync().await);
}

#[tokio::test]
async fn filtered_files_pause_with_the_reason() {
    let sandbox = Sandbox::new(false);
    let world = World::new(
        &sandbox,
        &[
            (".gitattributes", b"*.bin filter=lfs\n"),
            ("big.bin", b"one\n"),
        ],
    );
    let app = world.app();
    world.phone.write("big.bin", "two\n");
    world.phone.git(&["commit", "-q", "-a", "-m", "big"]);
    world.phone.git(&["push", "-q"]);

    let reason = EngineApp::paused(&app.sync().await);

    assert!(reason.contains("filter"), "{reason}");
    assert_eq!(world.pc.text("big.bin"), "one\n");
}

#[tokio::test]
async fn an_old_version_comes_back_as_a_normal_change() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(
        &sandbox,
        &[("a.md", b"first\r\n"), ("Old/gone.md", b"old\n")],
    );
    let app = world.app();
    world.pc.write("a.md", "second\n");
    world.pc.remove("Old/gone.md");
    app.sync().await;
    let history = app.engine.history(EngineApp::REPO).await.unwrap();
    assert_eq!(history[0].device.as_deref(), Some("PC"));
    let first = history[1].id.clone();

    let gone = RepoPath::new("Old/gone.md").unwrap();
    app.engine
        .restore_version(EngineApp::REPO, &history[0].id, gone)
        .await
        .unwrap();
    let note = RepoPath::new("a.md").unwrap();
    app.engine
        .restore_version(EngineApp::REPO, &first, note)
        .await
        .unwrap();

    assert_eq!(world.pc.text("Old/gone.md"), "old\n");
    assert_eq!(world.pc.read("a.md"), b"first\r\n");
    assert_eq!(app.trashed().await, ["a.md"]);
    EngineApp::idle(&app.sync().await);
    world.phone.sync();
    assert_eq!(world.phone.text("Old/gone.md"), "old\n");
}

#[tokio::test]
async fn keep_hidden_brings_the_notes_of_one_folder_into_the_repo() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[(".gitignore", b"Drafts/\n")]);
    let app = world.app();
    world.pc.write("Drafts/plan.md", "plan\n");
    world.pc.write("Drafts/huge.bin", "not a note\n");
    let groups = app.engine.hidden(EngineApp::REPO).await.unwrap();
    assert_eq!(groups.len(), 1);

    let folder = RepoPath::new("Drafts").unwrap();
    app.engine
        .keep_hidden(EngineApp::REPO, Some(folder))
        .await
        .unwrap();
    EngineApp::idle(&app.sync().await);
    world.phone.sync();

    assert_eq!(world.phone.text("Drafts/plan.md"), "plan\n");
    assert!(!world.phone.exists("Drafts/huge.bin"));
    assert_eq!(app.engine.hidden(EngineApp::REPO).await.unwrap(), []);
}

#[tokio::test]
async fn a_started_engine_syncs_by_itself() {
    let sandbox = Sandbox::new(false);
    let mut world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = EngineApp::new(&world.data, &world.pc.root, |s| s.sync_idle_secs = 1);
    world.pc.write("at-start.md", "1\n");

    app.engine.start().await;
    world.wait_for("at-start.md").await;
    world.pc.write("saved.md", "2\n");
    let saved = Instant::now();
    app.events.publish(AppEvent::RepoChanged(RepoChanged {
        repo_id: EngineApp::REPO.to_string(),
        paths: vec!["saved.md".to_string()],
        source: ChangeSource::Saved,
    }));
    world.wait_for("saved.md").await;
    assert!(saved.elapsed() >= Duration::from_millis(900));
    world.pc.write("resumed.md", "3\n");
    app.events.publish(AppEvent::Resumed);
    world.wait_for("resumed.md").await;

    // Off, then on again: it syncs at once.
    let repo = app.repos.get(EngineApp::REPO).await.unwrap();
    let mut settings = repo.settings.clone();
    settings.sync_on = false;
    app.repos
        .update(EngineApp::REPO, repo.name.clone(), settings.clone())
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(300)).await;
    world.pc.write("turned-on.md", "4\n");
    settings.sync_on = true;
    app.repos
        .update(EngineApp::REPO, repo.name, settings)
        .await
        .unwrap();
    world.wait_for("turned-on.md").await;

    app.repos.remove(EngineApp::REPO).await.unwrap();
    app.engine.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stop_does_not_wait_for_a_silent_server() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/r.git", listener.local_addr().unwrap());
    let (seen, connected) = std::sync::mpsc::channel();
    thread::spawn(move || {
        let mut held = Vec::new();
        for stream in listener.incoming() {
            held.push(stream);
            let _ = seen.send(());
        }
    });
    world.pc.git(&["remote", "set-url", "origin", &url]);
    app.engine.start().await;
    connected.recv_timeout(Duration::from_secs(10)).unwrap();

    let started = Instant::now();
    app.shutdown.cancel();
    app.engine.stop().await;

    assert!(
        started.elapsed() < Duration::from_secs(2),
        "{:?}",
        started.elapsed()
    );
}

// Run by `sync_resumes_after_kill` in a process of its own.
#[tokio::test]
#[ignore = "a child process of the kill test"]
async fn kill_child() {
    let (Ok(step), Some(dir)) = (std::env::var(Kill::STEP), std::env::var_os(Kill::DIR)) else {
        return;
    };
    let dir = PathBuf::from(dir);
    let none = dir.join("none");
    // Nothing else runs in this process.
    unsafe {
        git2::opts::set_search_path(ConfigLevel::Global, dir.join("home")).unwrap();
        git2::opts::set_search_path(ConfigLevel::XDG, &none).unwrap();
        git2::opts::set_search_path(ConfigLevel::System, &none).unwrap();
        git2::opts::set_search_path(ConfigLevel::ProgramData, &none).unwrap();
    }
    KILL_AT.set((step, dir.join("marker"))).unwrap();
    let app = EngineApp::open(&dir.join("app"));
    app.engine.set_step_probe(Kill::wait_here);
    app.sync().await;
}

#[tokio::test]
async fn sync_resumes_after_kill() {
    for step in Kill::STEPS {
        let sandbox = Sandbox::new(false);
        let mut world = World::new(&sandbox, &[("a.md", b"a\n"), ("b.md", b"b\n")]);
        drop(world.app());
        world.pc.write("a.md", "a from the pc\n");
        world.pc.write("pc.md", "only on the pc\n");
        world.phone.write("b.md", "b from the phone\n");
        world.phone.sync();

        Kill::child(sandbox.path(), step);
        let app = EngineApp::open(&world.data);
        EngineApp::idle(&app.sync().await);
        world.phone.sync();

        let pc = EngineApp::texts(&world.pc.root);
        assert_eq!(pc, EngineApp::texts(&world.phone.root), "{step:?}");
        let texts: Vec<&str> = pc.iter().map(|(_, text)| text.as_str()).collect();
        assert_eq!(
            texts,
            ["a from the pc\n", "b from the phone\n", "only on the pc\n"],
            "{step:?}"
        );
        assert_eq!(world.pc.status(), "", "{step:?}");
    }
}

#[tokio::test]
async fn a_keep_that_is_done_does_not_bring_a_later_deletion_back() {
    let sandbox = Sandbox::new(false);
    let world = Many::world(&sandbox);
    let app = world.app();
    world
        .pc
        .git(&["remote", "set-url", "origin", "http://127.0.0.1:1/r.git"]);
    for name in &Many::names()[..20] {
        world.pc.remove(name);
    }
    app.sync().await;
    let kept = app.answer(DeletionAnswer::Keep).await;
    assert!(matches!(kept, SyncState::Offline { .. }), "{kept:?}");
    assert!(world.pc.exists("Books/n07.md"));

    world.pc.remove("Books/n07.md");
    app.sync().await;

    assert!(!world.pc.exists("Books/n07.md"));
}

#[tokio::test]
async fn keep_brings_back_what_another_program_removed_and_committed() {
    let sandbox = Sandbox::new(false);
    let mut world = Many::world(&sandbox);
    let app = world.app();
    let tip = world.remote_tip();
    let gone = &Many::names()[..25];
    for name in gone {
        world.pc.git(&["rm", "-q", name]);
    }
    world.pc.git(&["commit", "-q", "-m", "clean up"]);
    let theirs = world.head();

    let question = EngineApp::question(&app.sync().await);

    assert!(!question.incoming);
    assert_eq!((question.count, question.still_on_disk), (25, 0));
    assert_eq!(world.remote_tip(), tip);

    EngineApp::idle(&app.answer(DeletionAnswer::Keep).await);
    world.phone.sync();

    for name in gone {
        assert!(world.pc.exists(name) && world.phone.exists(name), "{name}");
    }
    // A new commit on top: the other program's commit stays.
    world
        .pc
        .git(&["merge-base", "--is-ancestor", &theirs, "HEAD"]);
    assert_eq!(world.pc.status(), "");
}

#[tokio::test]
async fn text_saved_in_folium_gives_no_mark_on_the_other_device() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"first\n")]);
    let pc = world.app();
    let phone = EngineApp::new(&sandbox.path().join("phone-app"), &world.phone.root, |_| {});
    let note = RepoPath::new("a.md").unwrap();
    let read = phone.read_notes.opened(EngineApp::REPO, note.clone()).await;
    assert_eq!(read.unwrap(), None);

    world.pc.write("a.md", "typed\n");
    EngineApp::tell_saved(&pc.events, "a.md");
    EngineApp::idle(&pc.sync().await);
    EngineApp::idle(&phone.sync().await);
    phone.read_notes.settle().await;

    assert_eq!(world.phone.text("a.md"), "typed\n");
    let mark = phone.read_notes.opened(EngineApp::REPO, note).await;
    assert_eq!(mark.unwrap(), None);
}

#[tokio::test]
async fn a_file_of_another_program_gives_a_mark_on_the_other_device() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"first\n")]);
    let pc = world.app();
    let phone = EngineApp::new(&sandbox.path().join("phone-app"), &world.phone.root, |_| {});
    let note = RepoPath::new("a.md").unwrap();
    let read = phone.read_notes.opened(EngineApp::REPO, note.clone()).await;
    assert_eq!(read.unwrap(), None);

    world.pc.write("a.md", "from an agent\n");
    EngineApp::tell_outside(&pc.events, "a.md");
    EngineApp::idle(&pc.sync().await);
    EngineApp::idle(&phone.sync().await);
    phone.read_notes.settle().await;

    let seconds = world.pc.git(&["log", "-1", "--format=%ct"]);
    let at_ms = seconds.trim().parse::<u64>().unwrap() * 1000;
    let mark = phone.read_notes.opened(EngineApp::REPO, note).await;
    assert_eq!(mark.unwrap(), Some(NoteChange { at_ms }));
    assert!(pc.read_notes.uncommitted(EngineApp::REPO).await.is_empty());
}

#[tokio::test]
async fn only_a_file_that_no_commit_could_take_keeps_its_mark() {
    let sandbox = Sandbox::new(false);
    let world = World::new(
        &sandbox,
        &[
            (".gitattributes", b"*.bin filter=lfs\n"),
            ("big.bin", b"one\n"),
            ("page.html", b"<p>one</p>\n"),
        ],
    );
    let app = world.app();
    world.pc.write("big.bin", "two\n");
    EngineApp::tell_outside(&app.events, "big.bin");
    // Written, and then back to what the last commit holds.
    EngineApp::tell_outside(&app.events, "page.html");

    EngineApp::idle(&app.sync().await);

    let waiting = app.read_notes.uncommitted(EngineApp::REPO).await;
    assert_eq!(waiting, ["big.bin"]);
}

#[tokio::test]
async fn a_commit_that_fails_keeps_the_marks() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    fs::write(
        sandbox.path().join("home/.gitconfig"),
        "[core]\n\tautocrlf = false\n",
    )
    .unwrap();
    world.pc.write("a.md", "changed\n");
    EngineApp::tell_outside(&app.events, "a.md");

    app.sync().await;

    let waiting = app.read_notes.uncommitted(EngineApp::REPO).await;
    assert_eq!(waiting, ["a.md"]);
}

// A PC and a phone that both hold `a.md`, which the phone has read.
struct Typing<'a> {
    world: World<'a>,
    pc: EngineApp,
    phone: EngineApp,
}

impl<'a> Typing<'a> {
    const FIRST: &'static str = "first\n\nmiddle\n\nlast\n";
    const TYPED: &'static str = "first\n\nmiddle\n\nlast, typed on the PC\n";

    // The PC then saved typed words and synced them.
    async fn new(sandbox: &'a Sandbox) -> Self {
        let world = World::new(sandbox, &[("a.md", Self::FIRST.as_bytes())]);
        let pc = world.app();
        let phone = EngineApp::new(&sandbox.path().join("phone-app"), &world.phone.root, |_| {});
        let read = phone.read_notes.opened(EngineApp::REPO, Self::note()).await;
        assert_eq!(read.unwrap(), None);
        world.pc.write("a.md", Self::TYPED);
        EngineApp::tell_saved(&pc.events, "a.md");
        EngineApp::idle(&pc.sync().await);
        Self { world, pc, phone }
    }

    fn note() -> RepoPath {
        RepoPath::new("a.md").unwrap()
    }

    async fn agent_writes(&self, text: &str) {
        self.world.pc.write("a.md", text);
        EngineApp::tell_outside(&self.pc.events, "a.md");
        EngineApp::idle(&self.pc.sync().await);
    }

    async fn kept(&self) -> String {
        let copy = self
            .phone
            .read_notes
            .text(EngineApp::REPO, Self::note())
            .await;
        String::from_utf8(copy.unwrap().unwrap()).unwrap()
    }
}

#[tokio::test]
async fn typed_text_of_an_earlier_sync_is_not_in_the_change() {
    let sandbox = Sandbox::new(false);
    let typing = Typing::new(&sandbox).await;
    let agent = "first, by an agent\n\nmiddle\n\nlast, typed on the PC\n";
    typing.agent_writes(agent).await;

    EngineApp::idle(&typing.phone.sync().await);
    typing.phone.read_notes.settle().await;

    assert_eq!(typing.kept().await, Typing::TYPED);
    let change = typing
        .phone
        .engine
        .note_change_text(EngineApp::REPO, Typing::note())
        .await
        .unwrap();
    let added: String = change
        .parts
        .iter()
        .filter(|part| part.change != TextChange::Same)
        .map(|part| part.text.as_str())
        .collect();
    assert!(added.contains("by an agent"), "{added}");
    assert!(!added.contains("typed"), "{added}");
}

#[tokio::test]
async fn words_of_this_device_that_are_not_synced_are_not_in_the_change() {
    let sandbox = Sandbox::new(false);
    let typing = Typing::new(&sandbox).await;
    typing
        .agent_writes("first\n\nmiddle, by an agent\n\nlast, typed on the PC\n")
        .await;
    let own = "first, typed on the phone\n\nmiddle\n\nlast\n";
    typing.world.phone.write("a.md", own);
    EngineApp::tell_saved(&typing.phone.events, "a.md");

    EngineApp::idle(&typing.phone.sync().await);
    typing.phone.read_notes.settle().await;

    assert_eq!(
        typing.world.phone.text("a.md"),
        "first, typed on the phone\n\nmiddle, by an agent\n\nlast, typed on the PC\n"
    );
    assert_eq!(typing.kept().await, own);
}

#[tokio::test]
async fn a_change_that_was_taken_back_is_not_named() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"first\n")]);
    let app = world.app();
    let note = RepoPath::new("a.md").unwrap();
    app.read_notes
        .opened(EngineApp::REPO, note.clone())
        .await
        .unwrap();
    world.pc.write("a.md", "by an agent\n");
    EngineApp::tell_outside(&app.events, "a.md");
    app.read_notes.settle().await;

    app.engine
        .bring_back_read_text(EngineApp::REPO, note)
        .await
        .unwrap();
    world.pc.write("a.md", "first\ntyped\n");
    EngineApp::tell_saved(&app.events, "a.md");
    EngineApp::idle(&app.sync().await);

    let message = world.pc.git(&["log", "-1", "--format=%B"]);
    assert!(message.contains("Folium-Device:"), "{message}");
    assert!(!message.contains("Folium-Outside:"), "{message}");
}

#[tokio::test]
async fn an_undo_of_the_bring_back_names_the_file_again() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"first\n")]);
    let app = world.app();
    let note = RepoPath::new("a.md").unwrap();
    app.read_notes
        .opened(EngineApp::REPO, note.clone())
        .await
        .unwrap();
    world.pc.write("a.md", "by an agent\n");
    EngineApp::tell_outside(&app.events, "a.md");
    app.read_notes.settle().await;

    let back = app
        .engine
        .bring_back_read_text(EngineApp::REPO, note.clone())
        .await
        .unwrap();
    assert!(app.read_notes.uncommitted(EngineApp::REPO).await.is_empty());
    let undone = app
        .engine
        .undo_read_text(EngineApp::REPO, note, back.version, back.trash_id.unwrap())
        .await
        .unwrap();

    assert!(undone);
    assert_eq!(app.read_notes.uncommitted(EngineApp::REPO).await, ["a.md"]);
}
