use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use common::request::AddRepo;
use common::structs::{DeletionAnswer, Repo, SyncState};
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::host::SyncHostType;
use folium_lib::services::sync::SyncStep;

use super::git::credentials::Refusing;
use super::git::sandbox::Sandbox;

const TOKEN: &str = "made-up-Token-value";
const OTHER_NOTES: &str = "This address already holds other notes. Folium did not change \
     anything. Use an empty repository, or clone this one instead.";

// The app of one device with one repo that has no remote yet.
struct Desk<'a> {
    sandbox: &'a Sandbox,
    core: SyncCore,
    repo: Repo,
    root: PathBuf,
}

impl<'a> Desk<'a> {
    // A repo as "New repo" makes it: no commit, no remote.
    async fn new(sandbox: &'a Sandbox) -> Self {
        Self::add(
            sandbox,
            AddRepo::New {
                root: None,
                name: None,
                dye: None,
                icon: None,
            },
        )
        .await
    }

    // A git repo with these notes committed and no remote.
    async fn with_notes(sandbox: &'a Sandbox, notes: &[(&str, &str)]) -> Self {
        let root = sandbox.path().join("garden");
        sandbox.git(sandbox.path(), &["init", "-q", "garden"]);
        for (path, text) in notes {
            fs::write(root.join(path), text).expect("note");
        }
        sandbox.git(&root, &["add", "-A"]);
        sandbox.git(&root, &["commit", "-q", "-m", "notes"]);
        let request = AddRepo::Open {
            root: root.to_string_lossy().into_owned(),
            sync: false,
            make: false,
        };
        Self::add(sandbox, request).await
    }

    async fn add(sandbox: &'a Sandbox, request: AddRepo) -> Self {
        let paths = AppPaths::new(sandbox.path().join("data"), sandbox.path().join("cache"));
        let core = SyncCore::new(
            paths,
            Arc::new(TokenStore::memory()),
            Arc::new(SyncHostType::None),
        );
        let repo = core.repos.add(request).await.expect("add");
        // Off, so that these tests see what a first address does.
        let mut settings = repo.settings.clone();
        settings.sync_on = false;
        settings.sync_branch = None;
        let repo = core
            .repos
            .update(&repo.id, repo.name, settings)
            .await
            .expect("off");
        let root = PathBuf::from(&repo.root);
        Self {
            sandbox,
            core,
            repo,
            root,
        }
    }

    async fn save(&self, address: &str) -> Result<bool, anyhow::Error> {
        self.core.sync.set_address(&self.repo.id, address).await
    }

    async fn sync(&self) -> SyncState {
        self.core.sync.sync_now(&self.repo.id).await.expect("sync")
    }

    async fn settings(&self) -> common::structs::RepoSettings {
        self.core
            .repos
            .get(&self.repo.id)
            .await
            .expect("repo")
            .settings
    }

    async fn shown(&self) -> Option<String> {
        self.core
            .repos
            .address(&self.repo.id)
            .await
            .expect("address")
    }

    fn token(&self) -> Option<String> {
        self.core.tokens.get(&self.repo.id).expect("token")
    }

    async fn keep_token(&self) {
        self.core
            .repos
            .set_token(&self.repo.id, Some(TOKEN.to_string()))
            .await
            .expect("token");
    }

    fn config(&self) -> Vec<u8> {
        fs::read(self.root.join(".git/config")).expect("config")
    }

    fn write(&self, path: &str, text: &str) {
        fs::write(self.root.join(path), text).expect("write");
    }

    // The files that the server holds on a branch.
    fn served(&self, branch: &str) -> Vec<String> {
        self.sandbox
            .git(
                &self.sandbox.remote(),
                &["ls-tree", "-r", "--name-only", branch],
            )
            .lines()
            .map(str::to_string)
            .collect()
    }

    fn server_refs(&self) -> String {
        self.sandbox.git(&self.sandbox.remote(), &["for-each-ref"])
    }

    fn idle(state: &SyncState) {
        assert!(
            matches!(state, SyncState::Idle { at_ms: Some(_), .. }),
            "{state:?}"
        );
    }

    fn failure(state: SyncState) -> String {
        match state {
            SyncState::Failed { message, .. } => message,
            other => panic!("no failure: {other:?}"),
        }
    }
}

#[tokio::test]
async fn the_address_is_written_as_origin_and_shown() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::new(&sandbox).await;
    assert_eq!(desk.shown().await, None);

    desk.save(&format!("  {}  ", sandbox.remote_url()))
        .await
        .expect("save");

    let origin = sandbox.git(&desk.root, &["remote", "get-url", "origin"]);
    assert_eq!(origin.trim(), sandbox.remote_url());
    assert_eq!(desk.shown().await, Some(sandbox.remote_url()));
}

#[tokio::test]
async fn a_repo_with_no_commit_syncs_after_an_address_is_saved() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::new(&sandbox).await;

    desk.save(&sandbox.remote_url()).await.expect("save");

    let settings = desk.settings().await;
    assert!(settings.sync_on);
    assert_eq!(settings.sync_branch.as_deref(), Some("main"));
    desk.write("Beans.md", "# Beans\n");
    Desk::idle(&desk.sync().await);
    assert_eq!(desk.served("main"), ["Beans.md"]);
}

#[tokio::test]
async fn an_empty_server_gets_all_notes_in_the_first_sync() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::with_notes(&sandbox, &[("Beans.md", "Sow.\n"), ("Peas.md", "Soak.\n")]).await;

    desk.save(&sandbox.remote_url()).await.expect("save");

    Desk::idle(&desk.sync().await);
    assert_eq!(desk.served("main"), ["Beans.md", "Peas.md"]);
}

#[tokio::test]
async fn a_second_empty_server_gets_all_notes_too() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::with_notes(&sandbox, &[("Beans.md", "Sow.\n")]).await;
    desk.save(&sandbox.remote_url()).await.expect("save");
    Desk::idle(&desk.sync().await);
    sandbox.git(sandbox.path(), &["init", "--bare", "-q", "second.git"]);
    let second = sandbox.path().join("second.git");

    desk.save(&second.to_string_lossy()).await.expect("save");

    Desk::idle(&desk.sync().await);
    let held = sandbox.git(&second, &["ls-tree", "-r", "--name-only", "main"]);
    assert_eq!(held.trim(), "Beans.md");
}

#[tokio::test]
async fn an_address_with_a_login_is_refused_and_nothing_changes() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::with_notes(&sandbox, &[("Beans.md", "Sow.\n")]).await;
    let config = desk.config();

    for address in [
        format!("https://someone:{TOKEN}@host.invalid/r.git"),
        format!("HTTPS://ghp_{TOKEN}@host.invalid/r.git"),
        "https://someone@host.invalid/r.git".to_string(),
        format!("https:\\\\someone:{TOKEN}@host.invalid\\r.git"),
        format!("https://host.invalid/r.git?token={TOKEN}"),
        format!("ssh://git:{TOKEN}@host.invalid/r.git"),
        format!("someone:{TOKEN}@host.invalid:me/r.git"),
        format!("ghp_{TOKEN}@host.invalid:me/r.git"),
    ] {
        let error = desk.save(&address).await.expect_err(&address).to_string();
        assert!(error.contains("Access token"), "{error}");
        assert!(!error.contains(TOKEN), "{error}");
    }
    assert!(desk.save("   ").await.is_err());

    assert_eq!(desk.config(), config);
    assert!(!desk.settings().await.sync_on);
    assert_eq!(desk.shown().await, None);
    // The user of an SSH address is no login.
    desk.save("git@host.invalid:me/r.git").await.expect("ssh");
}

#[tokio::test]
async fn other_notes_on_the_server_stop_the_first_sync() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("Beans.md", b"Theirs.\n")]);
    let desk = Desk::with_notes(&sandbox, &[("Beans.md", "Mine.\n")]).await;
    let server = desk.server_refs();
    desk.save(&sandbox.remote_url()).await.expect("save");

    for _ in 0..2 {
        assert_eq!(Desk::failure(desk.sync().await), OTHER_NOTES);
    }

    assert_eq!(desk.server_refs(), server);
    assert_eq!(
        fs::read_to_string(desk.root.join("Beans.md")).unwrap(),
        "Mine.\n"
    );
}

#[tokio::test]
async fn other_notes_under_another_branch_name_stop_the_first_sync() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("Theirs.md", b"Theirs.\n")]);
    let desk = Desk::with_notes(&sandbox, &[("Mine.md", "Mine.\n")]).await;
    sandbox.git(&desk.root, &["branch", "-m", "trunk"]);
    let server = desk.server_refs();
    desk.save(&sandbox.remote_url()).await.expect("save");

    assert_eq!(Desk::failure(desk.sync().await), OTHER_NOTES);

    assert_eq!(desk.server_refs(), server);
    assert!(!desk.root.join("Theirs.md").exists());
}

#[tokio::test]
async fn many_deletions_still_ask_in_the_first_sync_with_a_new_address() {
    let sandbox = Sandbox::new(false);
    let names: Vec<String> = (0..30).map(|at| format!("Seed {at}.md")).collect();
    let notes: Vec<(&str, &str)> = names.iter().map(|name| (name.as_str(), "seed\n")).collect();
    let desk = Desk::with_notes(&sandbox, &notes).await;
    // The server holds the same history, as after a move to another host.
    sandbox.git(&desk.root, &["push", "-q", &sandbox.remote_url(), "main"]);
    let server = desk.server_refs();
    for name in &names {
        fs::remove_file(desk.root.join(name)).expect("remove");
    }
    desk.write("Left.md", "left\n");

    desk.save(&sandbox.remote_url()).await.expect("save");

    let state = desk.sync().await;
    assert!(
        matches!(
            &state,
            SyncState::NeedsYou {
                deletions: Some(_),
                ..
            }
        ),
        "{state:?}"
    );
    assert_eq!(desk.server_refs(), server);
}

#[tokio::test]
async fn the_token_stays_on_the_same_host_and_goes_on_another() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::new(&sandbox).await;
    desk.core
        .repos
        .set_token(&desk.repo.id, Some(TOKEN.to_string()))
        .await
        .expect("token");

    // A token that was set before the first address is for that address.
    assert!(!desk.save("https://one.invalid/a.git").await.expect("first"));
    assert!(
        !desk
            .save("https://ONE.invalid:443/b.git")
            .await
            .expect("same")
    );
    assert_eq!(desk.token().as_deref(), Some(TOKEN));

    for other in [
        "https://two.invalid/a.git",
        "https://two.invalid:8443/a.git",
        "http://two.invalid:8443/a.git",
        "git@two.invalid:a.git",
    ] {
        desk.core
            .repos
            .set_token(&desk.repo.id, Some(TOKEN.to_string()))
            .await
            .expect("token");
        assert!(desk.save(other).await.expect(other), "{other}");
        assert_eq!(desk.token(), None, "{other}");
    }
}

#[tokio::test]
async fn the_token_of_the_old_server_is_not_sent_to_the_new_one() {
    let sandbox = Sandbox::new(false);
    let (old, new) = (Refusing::start(), Refusing::start());
    let desk = Desk::with_notes(&sandbox, &[("Beans.md", "Sow.\n")]).await;
    desk.save(&format!("http://127.0.0.1:{}/r.git", old.port))
        .await
        .expect("old");
    desk.core
        .repos
        .set_token(&desk.repo.id, Some(TOKEN.to_string()))
        .await
        .expect("token");
    desk.sync().await;
    assert_eq!(old.seen.lock().expect("lock").len(), 1);

    desk.save(&format!("http://127.0.0.1:{}/r.git", new.port))
        .await
        .expect("new");
    desk.sync().await;

    assert!(new.seen.lock().expect("lock").is_empty());
}

// Addresses that two readers of an address could take in two ways, or that are none.
#[tokio::test]
async fn an_address_that_can_be_read_in_two_ways_is_refused() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::new(&sandbox).await;
    desk.save("https://one.invalid/r.git").await.expect("first");
    desk.keep_token().await;
    let config = desk.config();
    let mut accepted = Vec::new();

    for address in [
        "https://one.invalid\\@evil.invalid/r.git",
        "https://one.invalid\\r.git",
        "https://one.invalid/a\\b.git",
        "https:\\\\evil.invalid\\r.git",
        "https://one.invalid#@evil.invalid/r.git",
        "https://one.invalid?@evil.invalid/r.git",
        "https://one.invalid#/r.git",
        "https://one.invalid/@evil.invalid/r.git",
        "https://one.invalid /r.git",
        "https://one.invalid/my r.git",
        "https://one.inva\tlid/r.git",
        "https://one.invalid/r\n.git",
        "https://one.invalid%40evil.invalid/r.git",
        "https://one.invalid%2F@evil.invalid/r.git",
        "https://a@b@one.invalid/r.git",
        "https://user:pa/ss@one.invalid/r.git",
        "https://user:12/ss@one.invalid/r.git",
        "https:///r.git",
        "https://:443/r.git",
        "https://one.invalid:/r.git",
        "https://one.invalid:abc/r.git",
        "https://one.invalid:99999/r.git",
        "https://on\u{e9}.invalid/r.git",
        "https:/one.invalid/r.git",
        "ftp://one.invalid/r.git",
        "ssh+git://one.invalid/r.git",
        "git@one.invalid\\evil.invalid:r.git",
        "git@@one.invalid:r.git",
        "git@one .invalid:r.git",
    ] {
        if desk.save(address).await.is_ok() {
            accepted.push(address);
        }
    }

    assert_eq!(accepted, Vec::<&str>::new());
    assert_eq!(desk.config(), config);
    assert_eq!(desk.token().as_deref(), Some(TOKEN));
}

#[tokio::test]
async fn an_address_with_one_reading_is_taken_as_that_server() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::new(&sandbox).await;
    desk.save("https://one.invalid/r.git").await.expect("first");
    desk.keep_token().await;

    assert!(
        !desk
            .save("HTTPS://ONE.invalid:443/s.git")
            .await
            .expect("same")
    );
    assert_eq!(
        desk.shown().await.as_deref(),
        Some("https://ONE.invalid:443/s.git")
    );
    assert!(desk.save("https://one.invalid./r.git").await.expect("dot"));
    for address in [
        "https://[::1]:8443/r.git",
        "git@one.invalid:me/r.git",
        "ssh://git@one.invalid:2222/r.git",
        "C:\\My Notes\\r #1.git",
        "/srv/git/my notes.git",
    ] {
        desk.save(address).await.expect(address);
    }
}

#[tokio::test]
async fn a_clone_address_that_can_be_read_in_two_ways_is_refused() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::new(&sandbox).await;

    for address in [
        "http://127.0.0.1:1\\@127.0.0.1:2/r.git",
        "https://one.invalid#@evil.invalid/r.git",
    ] {
        let root = sandbox.path().join("copy");
        let request = AddRepo::Clone {
            url: address.to_string(),
            root: Some(root.to_string_lossy().into_owned()),
            token: None,
            clone_id: "one".to_string(),
            sync: false,
            waiting: None,
        };
        let error = desk.core.repos.add(request).await.expect_err(address);

        assert_eq!(error.to_string(), "That is not an address.");
        assert!(!root.exists());
    }
}

// An address that another program wrote into the config, read by the git of this system.
#[tokio::test]
async fn the_token_is_not_sent_to_an_address_with_two_readings() {
    let sandbox = Sandbox::new(false);
    let (named, other) = (Refusing::start(), Refusing::start());
    let desk = Desk::with_notes(&sandbox, &[("Beans.md", "Sow.\n")]).await;
    let address = format!(
        "http://127.0.0.1:{}\\@127.0.0.1:{}/r.git",
        named.port, other.port
    );
    sandbox.git(&desk.root, &["remote", "add", "origin", &address]);
    desk.keep_token().await;
    let mut settings = desk.settings().await;
    settings.sync_on = true;
    desk.core
        .repos
        .update(&desk.repo.id, desk.repo.name.clone(), settings)
        .await
        .expect("sync on");

    desk.sync().await;

    for server in [named, other] {
        for header in server.seen.lock().expect("lock").iter() {
            let sent = header.rsplit(' ').next().unwrap_or_default();
            let sent = BASE64.decode(sent).expect("base64");
            assert!(!String::from_utf8_lossy(&sent).contains(TOKEN));
        }
    }
}

// The server as it is after the person removed the repo there and made it again.
fn empty_server(sandbox: &Sandbox) {
    fs::remove_dir_all(sandbox.remote()).expect("remove");
    sandbox.git(sandbox.path(), &["init", "--bare", "-q", "remote.git"]);
}

#[tokio::test]
async fn sync_recovers_after_other_notes_when_the_server_is_emptied() {
    for branch in ["main", "trunk"] {
        let sandbox = Sandbox::new(false);
        sandbox.seed(&[("Theirs.md", b"Theirs.\n")]);
        let desk = Desk::with_notes(&sandbox, &[("Mine.md", "Mine.\n")]).await;
        sandbox.git(&desk.root, &["branch", "-M", branch]);
        desk.save(&sandbox.remote_url()).await.expect("save");
        assert_eq!(Desk::failure(desk.sync().await), OTHER_NOTES);

        // A change that is made while sync is stopped is committed all the same.
        desk.write("Later.md", "Later.\n");
        assert_eq!(Desk::failure(desk.sync().await), OTHER_NOTES);
        let status = sandbox.git(&desk.root, &["status", "--porcelain"]);
        assert_eq!(status, "", "{branch}");

        empty_server(&sandbox);
        Desk::idle(&desk.sync().await);
        assert_eq!(desk.served(branch), ["Later.md", "Mine.md"]);
    }
}

#[tokio::test]
async fn a_failed_save_keeps_the_token_and_does_not_touch_the_config() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::new(&sandbox).await;
    desk.save("https://one.invalid/r.git").await.expect("first");
    desk.keep_token().await;
    let config = desk.root.join(".git/config");
    let written = || {
        fs::metadata(&config)
            .and_then(|found| found.modified())
            .unwrap()
    };
    let (before, at) = (desk.config(), written());
    tokio::time::sleep(Duration::from_millis(50)).await;
    // As another git program that writes the config.
    fs::write(desk.root.join(".git/config.lock"), "").expect("lock");

    assert!(desk.save("https://two.invalid/r.git").await.is_err());

    assert_eq!(desk.token().as_deref(), Some(TOKEN));
    assert_eq!(desk.config(), before);
    assert_eq!(written(), at);
}

#[tokio::test]
async fn the_synced_branch_moves_to_the_new_address_from_any_checkout() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::with_notes(&sandbox, &[("Beans.md", "Sow.\n")]).await;
    sandbox.git(&desk.root, &["remote", "add", "upstream", "/old/r.git"]);
    sandbox.git(&desk.root, &["config", "branch.main.remote", "upstream"]);
    sandbox.git(
        &desk.root,
        &["config", "branch.main.merge", "refs/heads/main"],
    );
    let mut settings = desk.settings().await;
    settings.sync_on = true;
    desk.core
        .repos
        .update(&desk.repo.id, desk.repo.name.clone(), settings)
        .await
        .expect("sync on");
    sandbox.git(&desk.root, &["checkout", "-q", "-b", "draft"]);
    assert_eq!(desk.shown().await.as_deref(), Some("/old/r.git"));

    desk.save(&sandbox.remote_url()).await.expect("save");

    let config = sandbox.git(&desk.root, &["config", "--list", "--local"]);
    assert!(!config.contains("branch.main.remote=upstream"), "{config}");
    assert_eq!(desk.shown().await, Some(sandbox.remote_url()));
}

#[tokio::test]
async fn a_login_that_was_in_the_old_address_is_asked_for() {
    let sandbox = Sandbox::new(false);
    for (stored, asks) in [(false, true), (true, false)] {
        let desk = Desk::new(&sandbox).await;
        let old = "https://someone:made-up@one.invalid/r.git";
        sandbox.git(&desk.root, &["remote", "add", "origin", old]);
        if stored {
            desk.keep_token().await;
        }

        let needed = desk.save("https://one.invalid/s.git").await.expect("save");

        assert_eq!(needed, asks, "a token in the store: {stored}");
    }
}

#[tokio::test]
async fn a_new_address_drops_the_deletion_question_and_its_answer() {
    let sandbox = Sandbox::new(false);
    let names: Vec<String> = (0..30).map(|at| format!("Seed {at}.md")).collect();
    let notes: Vec<(&str, &str)> = names.iter().map(|name| (name.as_str(), "seed\n")).collect();
    let desk = Desk::with_notes(&sandbox, &notes).await;
    let first = sandbox.remote_url();
    sandbox.git(&desk.root, &["push", "-q", &first, "main"]);
    sandbox.git(
        sandbox.path(),
        &["clone", "-q", "--bare", &first, "second.git"],
    );
    let second = sandbox
        .path()
        .join("second.git")
        .to_string_lossy()
        .into_owned();
    for name in &names {
        fs::remove_file(desk.root.join(name)).expect("remove");
    }
    desk.write("Left.md", "left\n");
    desk.save(&first).await.expect("save");
    let asked = |state: &SyncState| {
        matches!(
            state,
            SyncState::NeedsYou {
                deletions: Some(_),
                ..
            }
        )
    };
    assert!(asked(&desk.sync().await));

    // The answer is given while the first server cannot be reached.
    fs::rename(sandbox.remote(), sandbox.path().join("away.git")).expect("away");
    desk.core
        .sync
        .answer_deletions(&desk.repo.id, DeletionAnswer::Remove)
        .await
        .expect("answer");
    desk.save(&second).await.expect("second");

    assert!(
        asked(&desk.sync().await),
        "the answer for the old server held"
    );
}

#[tokio::test]
async fn a_new_address_drops_an_open_question_at_once() {
    let sandbox = Sandbox::new(false);
    let names: Vec<String> = (0..30).map(|at| format!("Seed {at}.md")).collect();
    let notes: Vec<(&str, &str)> = names.iter().map(|name| (name.as_str(), "seed\n")).collect();
    let desk = Desk::with_notes(&sandbox, &notes).await;
    let first = sandbox.remote_url();
    sandbox.git(&desk.root, &["push", "-q", &first, "main"]);
    for name in &names {
        fs::remove_file(desk.root.join(name)).expect("remove");
    }
    desk.write("Left.md", "left\n");
    desk.save(&first).await.expect("save");
    desk.sync().await;
    sandbox.git(sandbox.path(), &["init", "--bare", "-q", "empty.git"]);

    let empty = sandbox.path().join("empty.git");
    desk.save(&empty.to_string_lossy()).await.expect("empty");

    let state = desk.core.sync.state(&desk.repo.id).await.expect("state");
    assert!(matches!(state, SyncState::Idle { .. }), "{state:?}");
}

static HELD: AtomicBool = AtomicBool::new(false);
static GO: AtomicBool = AtomicBool::new(false);

struct Hold;

impl Hold {
    fn at_commit(step: SyncStep) {
        if step == SyncStep::Committed {
            HELD.store(true, Ordering::SeqCst);
            while !GO.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(5));
            }
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_new_address_waits_for_a_sync_that_runs() {
    let sandbox = Sandbox::new(false);
    let desk = Desk::with_notes(&sandbox, &[("Beans.md", "Sow.\n")]).await;
    desk.save(&sandbox.remote_url()).await.expect("save");
    sandbox.git(sandbox.path(), &["init", "--bare", "-q", "second.git"]);
    let second = sandbox
        .path()
        .join("second.git")
        .to_string_lossy()
        .into_owned();
    desk.core.sync.set_step_probe(Hold::at_commit);
    let (engine, id) = (desk.core.sync.clone(), desk.repo.id.clone());
    let running = tokio::spawn(async move { engine.sync_now(&id).await });
    for _ in 0..1000 {
        if HELD.load(Ordering::SeqCst) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    assert!(HELD.load(Ordering::SeqCst), "no sync reached its commit");

    let (engine, id) = (desk.core.sync.clone(), desk.repo.id.clone());
    let saving = tokio::spawn(async move { engine.set_address(&id, &second).await });
    tokio::time::sleep(Duration::from_millis(300)).await;
    let waited = !saving.is_finished();
    GO.store(true, Ordering::SeqCst);

    Desk::idle(&running.await.expect("join").expect("sync"));
    saving.await.expect("join").expect("save");
    assert!(waited, "the address changed during a sync");
    // The sync that ran used the first address to its end.
    assert_eq!(desk.served("main"), ["Beans.md"]);
}
