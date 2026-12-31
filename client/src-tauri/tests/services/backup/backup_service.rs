use std::fs;
use std::io::Read;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::request::AddRepo;
use common::structs::{
    AppEvent, AppSettings, BackupFile, BackupRepo, BackupSettings, RelayState, Repo, RepoColor,
};
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::events::EventBus;
use folium_lib::host::SyncHostType;
use folium_lib::services::relay::{RelayService, RelayTimes};
use folium_lib::services::repos::RepoService;
use folium_lib::services::sync::RepoProvisioner;
use folium_lib::sync_core::SyncCore;
use tauri_plugin_curia::curia::{Dispatcher, Level, LogEvent, Logger, Sink};
use tokio::sync::broadcast::Receiver;
use tokio_util::sync::CancellationToken;

use crate::services::sync::git::http::web_server::WebServer;
use crate::services::sync::git::sandbox::Sandbox;

// Made up, in the form that a host makes them.
const TOKEN: &str = "ghp_0123456789abcdefghij0123456789abcdef";

const A: &str = "11111111-1111-4111-8111-111111111111";
const B: &str = "22222222-2222-4222-8222-222222222222";

// Folium on one phone, with its own data folder.
struct Phone {
    data: PathBuf,
    repos: Arc<RepoService>,
    events: Receiver<AppEvent>,
}

impl Phone {
    fn new(sandbox: &Sandbox, name: &str) -> Self {
        Self::of(sandbox.path().join(name), true)
    }

    // The same data folder again is the same phone after a new start.
    fn of(data: PathBuf, backs_up: bool) -> Self {
        let tokens = Arc::new(TokenStore::memory());
        let bus = EventBus::new();
        let events = bus.subscribe();
        let repos = RepoService::new_shared(
            AppPaths::new(data.clone(), data.with_extension("cache")),
            tokens.clone(),
            RepoProvisioner::new_shared(tokens),
            bus,
        );
        repos.back_up(backs_up);
        Self {
            data,
            repos,
            events,
        }
    }

    fn file(&self) -> PathBuf {
        self.data.join("backup").join("folium.json")
    }

    fn text(&self) -> String {
        fs::read_to_string(self.file()).expect("a backup file")
    }

    fn backup(&self) -> BackupFile {
        serde_json::from_str(&self.text()).expect("a backup")
    }

    fn put(&self, backup: &BackupFile) {
        self.put_text(&serde_json::to_string(backup).unwrap());
    }

    fn put_text(&self, text: &str) {
        fs::create_dir_all(self.data.join("backup")).unwrap();
        fs::write(self.file(), text).unwrap();
    }

    // As at a start of the app.
    async fn start(&self) {
        self.repos.import_backup();
        self.repos.settle_backup().await;
    }

    async fn clone_of(&self, url: &str, waiting: Option<&str>) -> Result<Repo, anyhow::Error> {
        self.clone_as("", url, waiting).await
    }

    async fn clone_as(
        &self,
        clone_id: &str,
        url: &str,
        waiting: Option<&str>,
    ) -> Result<Repo, anyhow::Error> {
        self.repos
            .add(AddRepo::Clone {
                url: url.to_string(),
                root: None,
                token: None,
                clone_id: clone_id.to_string(),
                sync: true,
                waiting: waiting.map(str::to_string),
            })
            .await
    }

    fn sent(&mut self) -> Vec<AppEvent> {
        std::iter::from_fn(|| self.events.try_recv().ok()).collect()
    }

    async fn waiting_ids(&self) -> Vec<String> {
        let waiting = self.repos.waiting().await.unwrap();
        waiting.into_iter().map(|repo| repo.id).collect()
    }
}

// Holds every line that Folium logs in this process.
#[derive(Clone, Default)]
struct Logged(Arc<Mutex<Vec<LogEvent>>>);

impl Sink for Logged {
    fn level(&self) -> Level {
        Level::Trace
    }

    fn emit(&self, event: &LogEvent) {
        self.0.lock().unwrap().push(event.clone());
    }
}

struct Made;

impl Made {
    fn repo(id: &str, address: &str) -> BackupRepo {
        BackupRepo {
            id: id.to_string(),
            name: "Garden".to_string(),
            address: address.to_string(),
            branch: Some("main".to_string()),
            color: RepoColor::Green,
            dye: None,
            icon: None,
            sync_on: true,
            sync_idle_secs: 90,
            commit_message: "Beds from {device}".to_string(),
            deletion_limit: 7,
            inbox_folder: "Seeds".to_string(),
            pause_moved: true,
        }
    }

    fn backup(repos: Vec<BackupRepo>) -> BackupFile {
        BackupFile {
            version: BackupFile::VERSION,
            repos,
            settings: BackupSettings {
                author_name: Some("Robin Gardener".to_string()),
                author_email: Some("robin@example.invalid".to_string()),
                show_marks: true,
                external_content: true,
                relay_address: Some("https://sync.example.invalid".to_string()),
            },
        }
    }

    fn settings() -> AppSettings {
        AppSettings {
            device_name: "Pocket-42".to_string(),
            show_marks: true,
            external_content: true,
            relay_address: Some("https://sync.example.invalid".to_string()),
            author_name: Some("Robin Gardener".to_string()),
            author_email: Some("robin@example.invalid".to_string()),
            ..AppSettings::default()
        }
    }

    fn seeded() -> (Sandbox, WebServer) {
        let sandbox = Sandbox::new(false);
        sandbox.seed(&[("Beds.md", b"beds\n")]);
        let server = WebServer::git(sandbox.remote(), None);
        (sandbox, server)
    }
}

#[tokio::test]
async fn the_file_holds_the_repos_and_the_settings_and_no_secret() {
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "only-this-phone");
    phone
        .repos
        .set_app_settings(Made::settings())
        .await
        .unwrap();
    let repo = phone.clone_of(&server.url(), None).await.unwrap();
    let mut settings = repo.settings.clone();
    settings.color = RepoColor::Blue;
    settings.inbox_folder = "Seeds".to_string();
    let repo = phone
        .repos
        .update(&repo.id, "Allotment".to_string(), settings)
        .await
        .unwrap();

    let backup = phone.backup();
    assert_eq!(backup.version, 1);
    assert_eq!(backup.repos.len(), 1);
    let kept = &backup.repos[0];
    assert_eq!(kept.name, "Allotment");
    assert_eq!(kept.address, server.url());
    assert_eq!(kept.branch.as_deref(), Some("main"));
    assert_eq!(kept.color, RepoColor::Blue);
    assert!(kept.sync_on);
    assert_eq!(kept.inbox_folder, "Seeds");
    assert_eq!(kept.sync_idle_secs, 300);
    assert_eq!(kept.deletion_limit, 20);
    assert!(backup.settings == Made::backup(Vec::new()).settings);

    let root = PathBuf::from(&repo.root);
    let hex = "4f9a2c7e1b8d3a6f0c5e";
    let plain = Some("https://host.invalid/r.git".to_string());
    let mut table = vec![
        (
            format!("https://robin:{TOKEN}@host.invalid/r.git"),
            plain.clone(),
        ),
        (format!("https://{TOKEN}@host.invalid/r.git"), plain.clone()),
        (
            "https://host.invalid/r.git?access_token=s3cretquery#frag".to_string(),
            plain,
        ),
        (
            "git@host.invalid:me/r.git".to_string(),
            Some("git@host.invalid:me/r.git".to_string()),
        ),
        (
            "ssh://git@host.invalid:2222/me/r.git".to_string(),
            Some("ssh://git@host.invalid:2222/me/r.git".to_string()),
        ),
        // A folder on the disk is not an address for another phone.
        (sandbox.remote_url(), None),
    ];
    // Each of these holds, or could hold, a secret that cannot be taken out.
    let encoded = TOKEN.replace('_', "%5F");
    let mut refused = vec![
        "ssh://git@host.invalid/r.git?key=s3cretquery".to_string(),
        format!("https://host.invalid/{TOKEN}/r.git"),
        format!("https://host.invalid/r.git;access_token={TOKEN}"),
        format!("https://host.invalid/r.git&token={TOKEN}"),
        format!("https://host.invalid/{encoded}/r.git"),
        format!("git@host.invalid:{TOKEN}/r.git"),
        format!("https://host.invalid/t/{hex}/r.git"),
        format!("https://host.invalid/x-{hex}.git"),
    ];
    for prefix in [
        "ghp_",
        "gho_",
        "ghu_",
        "ghs_",
        "ghr_",
        "github_pat_",
        "glpat-",
        "gldt-",
        "glptt-",
        "glrt-",
        "glcbt-",
    ] {
        refused.push(format!("https://host.invalid/{prefix}{hex}/r.git"));
        refused.push(format!("https://host.invalid/a-{prefix}short/r.git"));
    }
    for part in [
        "a;b", "a=b", "a&b", "a,b", "a@b", "a:b", "a%3Bb", "a%3Db", "a%26b", "a%2Cb", "a%3Fb",
        "a%23b", "a%40b", "a%253Bb", "a%zz", "a%00b",
    ] {
        refused.push(format!("https://host.invalid/{part}/r.git"));
    }
    table.extend(refused.into_iter().map(|address| (address, None)));
    // Ordinary names, with digits and dates.
    for name in [
        "me/notes-2024-01-05.git",
        "me/garden_plan_of_the_allotment_2024_q3.git",
        "me/allotmentnotes2024january",
        "me/q1report2024final.git",
        "org/project/_git/Garden%20Notes%202025",
        "~robin/beds.(old)+new/20241231235959123456789.git",
        "a1b2c3/r.git",
    ] {
        let address = format!("https://host.invalid/{name}");
        table.push((address.clone(), Some(address)));
    }

    for (address, expected) in table {
        sandbox.git(&root, &["remote", "set-url", "origin", &address]);
        phone
            .repos
            .update(&repo.id, repo.name.clone(), repo.settings.clone())
            .await
            .unwrap();

        let found = phone.backup().repos.first().map(|r| r.address.clone());
        assert_eq!(found, expected, "{address}");
        let text = phone.text();
        for secret in [
            TOKEN,
            hex,
            "s3cretquery",
            "Pocket-42",
            "only-this-phone",
            "root",
        ] {
            assert!(!text.contains(secret), "{secret} in {text}");
        }
    }
}

#[tokio::test]
async fn a_repo_without_an_address_or_removed_from_folium_is_not_in_the_file() {
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "old");
    phone
        .repos
        .add(AddRepo::New {
            root: None,
            name: None,
            dye: None,
            icon: None,
        })
        .await
        .unwrap();
    assert_eq!(phone.backup().repos.len(), 0);
    let repo = phone.clone_of(&server.url(), None).await.unwrap();
    assert_eq!(phone.backup().repos.len(), 1);

    phone.repos.remove(&repo.id).await.unwrap();

    assert_eq!(phone.backup().repos.len(), 0);
}

#[tokio::test]
async fn a_phone_that_has_no_file_yet_gets_one_at_the_start() {
    let (sandbox, server) = Made::seeded();
    let first = Phone::of(sandbox.path().join("old"), false);
    first.clone_of(&server.url(), None).await.unwrap();
    assert!(!first.file().exists());

    let phone = Phone::new(&sandbox, "old");
    phone.start().await;

    assert_eq!(phone.backup().repos.len(), 1);
}

#[tokio::test]
async fn an_address_that_changes_is_written() {
    let (sandbox, server) = Made::seeded();
    let data = sandbox.path().join("old");
    let phone = Phone::new(&sandbox, "old");
    let repo = phone.clone_of(&server.url(), None).await.unwrap();
    let file = fs::read_to_string(phone.file()).unwrap();
    assert!(file.contains(&server.url()));

    let core = SyncCore::new(
        AppPaths::new(data, sandbox.path().join("cache")),
        Arc::new(TokenStore::memory()),
        Arc::new(SyncHostType::None),
    );
    core.repos.back_up(true);
    core.sync
        .set_address(&repo.id, "https://other.invalid/r.git")
        .await
        .unwrap();

    assert_eq!(
        phone.backup().repos[0].address,
        "https://other.invalid/r.git"
    );
}

#[tokio::test]
async fn the_notebook_for_ideas_is_kept_and_stays_out_of_the_backup() {
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "ideas");
    let mut settings = Made::settings();
    settings.ideas_repo = Some("only-on-this-phone".to_string());
    phone.repos.set_app_settings(settings).await.unwrap();
    phone.clone_of(&server.url(), None).await.unwrap();

    let kept = phone.repos.app_settings().await.unwrap().ideas_repo;
    assert_eq!(kept.as_deref(), Some("only-on-this-phone"));
    let text = std::fs::read_to_string(phone.file()).unwrap();
    assert!(!text.contains("only-on-this-phone"));
}

// A folder belongs to one computer.
#[tokio::test]
async fn the_backup_holds_no_trusted_folder_of_outside_files() {
    let sandbox = Sandbox::new(false);
    let phone = Phone::new(&sandbox, "trusted");
    let mut settings = Made::settings();
    settings.trusted_folders = vec!["only-on-this-computer".to_string()];

    phone.repos.set_app_settings(settings).await.unwrap();

    assert!(!phone.text().contains("only-on-this-computer"));
    assert!(!phone.text().contains("trusted_folders"));
}

#[tokio::test]
async fn nothing_is_written_or_read_where_there_is_no_backup() {
    let (sandbox, server) = Made::seeded();
    let computer = Phone::of(sandbox.path().join("pc"), false);
    computer.start().await;
    computer.clone_of(&server.url(), None).await.unwrap();
    computer
        .repos
        .set_app_settings(Made::settings())
        .await
        .unwrap();
    assert!(!computer.file().exists());

    let other = Phone::of(sandbox.path().join("other"), false);
    other.put(&Made::backup(vec![Made::repo(A, &server.url())]));
    other.start().await;

    assert_eq!(other.waiting_ids().await, Vec::<String>::new());
    assert!(!other.data.join("settings.json").exists());
}

#[tokio::test]
async fn a_new_phone_reads_the_file_into_its_settings_and_the_waiting_list() {
    let sandbox = Sandbox::new(false);
    let phone = Phone::new(&sandbox, "new");
    let backup = Made::backup(vec![
        Made::repo(A, "https://host.invalid/a.git"),
        Made::repo(B, "https://host.invalid/b.git"),
    ]);
    phone.put(&backup);

    phone.start().await;

    let waiting = phone.repos.waiting().await.unwrap();
    assert_eq!(waiting.len(), 2);
    assert_eq!(waiting[0].id, A);
    assert_eq!(waiting[0].name, "Garden");
    assert_eq!(waiting[0].address, "https://host.invalid/a.git");
    assert_eq!(waiting[0].color, RepoColor::Green);
    assert_eq!(phone.repos.list().await.unwrap(), []);
    let settings = phone.repos.app_settings().await.unwrap();
    assert!(settings.show_marks && settings.external_content);
    assert_eq!(settings.author_name.as_deref(), Some("Robin Gardener"));
    assert_eq!(
        settings.relay_address.as_deref(),
        Some("https://sync.example.invalid")
    );
    assert_eq!(settings.device_name, tauri_plugin_os::hostname());
    // The repos that wait stay in the file, also after a change.
    phone.repos.set_app_settings(settings).await.unwrap();
    assert!(phone.backup() == backup);
}

#[tokio::test]
async fn a_phone_with_its_own_list_or_settings_keeps_them() {
    for own in ["repos.json", "settings.json"] {
        let sandbox = Sandbox::new(false);
        let phone = Phone::new(&sandbox, "used");
        phone.put(&Made::backup(vec![Made::repo(
            A,
            "https://host.invalid/a.git",
        )]));
        let content = match own {
            "repos.json" => "[]".to_string(),
            _ => serde_json::to_string(&AppSettings::default()).unwrap(),
        };
        fs::write(phone.data.join(own), content).unwrap();

        phone.start().await;

        assert_eq!(phone.waiting_ids().await, Vec::<String>::new(), "{own}");
        assert_eq!(phone.backup().repos.len(), 0, "{own}");
    }
}

#[tokio::test]
async fn an_import_that_stopped_in_the_middle_goes_on_at_the_next_start() {
    let sandbox = Sandbox::new(false);
    let phone = Phone::new(&sandbox, "new");
    let repos = vec![
        Made::repo(A, "https://host.invalid/a.git"),
        Made::repo(B, "https://host.invalid/b.git"),
    ];
    phone.put(&Made::backup(repos.clone()));
    // The waiting list was written and the settings were not.
    fs::write(
        phone.data.join("waiting.json"),
        serde_json::to_vec(&repos).unwrap(),
    )
    .unwrap();

    phone.start().await;

    assert_eq!(phone.waiting_ids().await, [A, B]);
    assert!(phone.repos.app_settings().await.unwrap().show_marks);
}

#[tokio::test]
async fn a_damaged_file_or_a_later_one_is_left_as_it_is() {
    let sandbox = Sandbox::new(false);
    for text in ["{ not json", r#"{"version":2,"new_things":[]}"#] {
        let phone = Phone::new(&sandbox, &format!("new{}", text.len()));
        phone.put_text(text);

        phone.start().await;

        assert_eq!(phone.waiting_ids().await, Vec::<String>::new());
        assert!(!phone.data.join("settings.json").exists());
        assert_eq!(phone.text(), text);
    }

    // A later version keeps its file also when this one changes something.
    let phone = Phone::new(&sandbox, "later");
    phone.put_text(r#"{"version":2}"#);
    phone
        .repos
        .set_app_settings(Made::settings())
        .await
        .unwrap();
    phone.start().await;
    assert_eq!(phone.text(), r#"{"version":2}"#);
}

#[tokio::test]
async fn a_waiting_repo_is_downloaded_with_its_settings_on_its_branch() {
    let (sandbox, server) = Made::seeded();
    let seed = sandbox.path().join("seed");
    sandbox.git(&seed, &["checkout", "-q", "-b", "allotment"]);
    fs::write(seed.join("Plot.md"), "plot\n").unwrap();
    fs::remove_file(seed.join("Beds.md")).unwrap();
    sandbox.git(&seed, &["add", "-A"]);
    sandbox.git(&seed, &["commit", "-q", "-m", "plot"]);
    sandbox.git(&seed, &["push", "-q", "origin", "allotment"]);
    let mut phone = Phone::new(&sandbox, "new");
    let mut wanted = Made::repo(A, &server.url());
    wanted.branch = Some("allotment".to_string());
    phone.put(&Made::backup(vec![wanted.clone()]));
    phone.start().await;
    phone.sent();

    let repo = phone.clone_of(&server.url(), Some(A)).await.unwrap();

    assert_eq!(repo.id, A);
    assert_eq!(repo.name, "Garden");
    assert_eq!(repo.settings.color, RepoColor::Green);
    assert!(repo.settings.sync_on);
    assert_eq!(repo.settings.sync_branch.as_deref(), Some("allotment"));
    assert_eq!(repo.settings.sync_idle_secs, 90);
    assert_eq!(repo.settings.commit_message, "Beds from {device}");
    assert_eq!(repo.settings.deletion_limit, 7);
    assert_eq!(repo.settings.inbox_folder, "Seeds");
    let root = PathBuf::from(&repo.root);
    assert!(root.join("Plot.md").is_file());
    assert!(!root.join("Beds.md").exists());
    assert_eq!(phone.waiting_ids().await, Vec::<String>::new());
    let sent = phone.sent();
    assert!(sent.contains(&AppEvent::WaitingChanged));
    assert!(!sent.iter().any(|e| matches!(e, AppEvent::BranchMissing(_))));
    assert!(phone.backup().repos == [wanted]);
}

#[tokio::test]
async fn an_old_pause_of_thirty_seconds_in_a_backup_becomes_five_minutes() {
    let (sandbox, server) = Made::seeded();
    let mut old = Made::repo(A, &server.url());
    old.sync_idle_secs = 30;
    old.pause_moved = false;
    let mut chosen = old.clone();
    chosen.pause_moved = true;
    for (name, wanted, seconds) in [("older", old, 300), ("chosen", chosen, 30)] {
        let phone = Phone::new(&sandbox, name);
        phone.put(&Made::backup(vec![wanted]));
        phone.start().await;

        let repo = phone.clone_of(&server.url(), Some(A)).await.unwrap();

        assert_eq!(repo.settings.sync_idle_secs, seconds, "{name}");
    }
}

#[tokio::test]
async fn a_branch_that_is_gone_gives_the_main_branch_and_says_so() {
    let (sandbox, server) = Made::seeded();
    let mut phone = Phone::new(&sandbox, "new");
    let mut wanted = Made::repo(A, &server.url());
    wanted.branch = Some("gone".to_string());
    phone.put(&Made::backup(vec![wanted]));
    phone.start().await;
    phone.sent();

    let repo = phone.clone_of(&server.url(), Some(A)).await.unwrap();

    assert_eq!(repo.settings.sync_branch.as_deref(), Some("main"));
    assert!(repo.settings.sync_on);
    let missing = phone.sent().into_iter().find_map(|e| match e {
        AppEvent::BranchMissing(missing) => Some(missing),
        _ => None,
    });
    let missing = missing.expect("an event");
    assert_eq!(missing.repo_id, A);
    assert_eq!(missing.wanted, "gone");
    assert_eq!(missing.used.as_deref(), Some("main"));
}

#[tokio::test]
async fn a_download_that_fails_keeps_the_repo_waiting() {
    let server = WebServer::status("404 Not Found");
    let sandbox = Sandbox::new(false);
    let phone = Phone::new(&sandbox, "new");
    phone.put(&Made::backup(vec![Made::repo(A, &server.url())]));
    phone.start().await;

    let failed = phone.clone_of(&server.url(), Some(A)).await.unwrap_err();

    assert!(!failed.to_string().is_empty());
    assert_eq!(phone.waiting_ids().await, [A]);
    assert_eq!(phone.repos.list().await.unwrap(), []);
    assert_eq!(phone.backup().repos.len(), 1);
    // And it can be tried again.
    assert!(phone.clone_of(&server.url(), Some(A)).await.is_err());
}

#[tokio::test]
async fn one_waiting_repo_downloads_only_once_at_a_time() {
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "new");
    phone.put(&Made::backup(vec![Made::repo(A, &server.url())]));
    phone.start().await;
    let url = server.url();

    let (one, two) = tokio::join!(phone.clone_of(&url, Some(A)), phone.clone_of(&url, Some(A)));

    assert!(one.is_ok() != two.is_ok());
    let refused = one.err().or(two.err()).unwrap().to_string();
    assert_eq!(refused, "This notebook is downloading already.");
    assert_eq!(phone.repos.list().await.unwrap().len(), 1);
    let gone = phone.clone_of(&url, Some(A)).await.unwrap_err();
    assert_eq!(gone.to_string(), "This notebook is not waiting any more.");
}

#[tokio::test]
async fn a_repo_can_be_taken_from_the_waiting_list() {
    let sandbox = Sandbox::new(false);
    let mut phone = Phone::new(&sandbox, "new");
    phone.put(&Made::backup(vec![
        Made::repo(A, "https://host.invalid/a.git"),
        Made::repo(B, "https://host.invalid/b.git"),
    ]));
    phone.start().await;
    phone.sent();

    phone.repos.remove_waiting(A).await.unwrap();

    assert_eq!(phone.waiting_ids().await, [B]);
    assert_eq!(phone.sent(), [AppEvent::WaitingChanged]);
    assert_eq!(phone.backup().repos.len(), 1);
}

#[tokio::test]
async fn a_stop_between_the_two_writes_of_a_download_is_put_right_at_the_next_start() {
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "new");
    let wanted = vec![Made::repo(A, &server.url())];
    phone.put(&Made::backup(wanted.clone()));
    phone.start().await;
    phone.clone_of(&server.url(), Some(A)).await.unwrap();
    // As if the list was written and the waiting list was not.
    fs::write(
        phone.data.join("waiting.json"),
        serde_json::to_vec(&wanted).unwrap(),
    )
    .unwrap();

    let phone = Phone::new(&sandbox, "new");
    phone.start().await;

    assert_eq!(phone.waiting_ids().await, Vec::<String>::new());
    assert_eq!(phone.repos.list().await.unwrap().len(), 1);
    assert_eq!(phone.backup().repos.len(), 1);
}

#[tokio::test]
async fn a_backup_that_cannot_be_written_stops_nothing() {
    let sandbox = Sandbox::new(false);
    let phone = Phone::new(&sandbox, "old");
    fs::create_dir_all(&phone.data).unwrap();
    // A file stands where the folder of the backup goes.
    fs::write(phone.data.join("backup"), "x").unwrap();

    phone
        .repos
        .set_app_settings(Made::settings())
        .await
        .unwrap();
    phone
        .repos
        .add(AddRepo::New {
            root: None,
            name: None,
            dye: None,
            icon: None,
        })
        .await
        .unwrap();

    assert_eq!(phone.repos.list().await.unwrap().len(), 1);
}

#[tokio::test]
async fn a_server_address_from_the_backup_is_not_joined_by_itself() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let address = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let sandbox = Sandbox::new(false);
    let phone = Phone::new(&sandbox, "new");
    let mut backup = Made::backup(Vec::new());
    backup.settings.relay_address = Some(address);
    phone.put(&backup);
    phone.start().await;
    let core = SyncCore::new(
        AppPaths::new(phone.data.clone(), sandbox.path().join("cache")),
        Arc::new(TokenStore::memory()),
        Arc::new(SyncHostType::None),
    );
    let relay = RelayService::new_shared(
        core.repos.clone(),
        core.sync.clone(),
        core.tokens.clone(),
        core.events.clone(),
        CancellationToken::new(),
        RelayTimes::default(),
    );

    relay.start().await;
    tokio::time::sleep(Duration::from_millis(500)).await;

    let asked = listener
        .accept()
        .map(|(mut stream, _)| stream.read(&mut [0; 1]).is_ok());
    assert!(asked.is_err(), "Folium called the server");
    // The page offers to join again, in the group of the sync server only.
    assert_eq!(
        relay.state().state,
        RelayState::Failed {
            reason: "Join again with a new code.".to_string(),
            join_again: true,
        }
    );
    relay.stop().await;
}

#[tokio::test]
async fn an_import_that_fails_leaves_the_file_as_it_is() {
    let sandbox = Sandbox::new(false);
    for blocked in ["waiting.json", "settings.json"] {
        let phone = Phone::new(&sandbox, &format!("new-{blocked}"));
        phone.put(&Made::backup(vec![Made::repo(
            A,
            "https://host.invalid/a.git",
        )]));
        let before = fs::read(phone.file()).unwrap();
        // A folder stands where the file goes.
        fs::create_dir_all(phone.data.join(blocked)).unwrap();

        phone.repos.import_backup();
        fs::remove_dir(phone.data.join(blocked)).unwrap();
        phone.repos.settle_backup().await;
        phone
            .repos
            .set_app_settings(AppSettings::default())
            .await
            .unwrap();
        phone
            .repos
            .add(AddRepo::New {
                root: None,
                name: None,
                dye: None,
                icon: None,
            })
            .await
            .unwrap();

        assert_eq!(fs::read(phone.file()).unwrap(), before, "{blocked}");
    }
}

#[tokio::test]
async fn an_id_that_is_listed_already_is_not_listed_twice() {
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "new");
    let wanted = vec![Made::repo(A, &server.url())];
    phone.put(&Made::backup(wanted.clone()));
    phone.start().await;
    phone.clone_of(&server.url(), Some(A)).await.unwrap();
    // The row stayed, as after a write of the waiting list that failed.
    fs::write(
        phone.data.join("waiting.json"),
        serde_json::to_vec(&wanted).unwrap(),
    )
    .unwrap();

    let again = phone.clone_of(&server.url(), Some(A)).await.unwrap_err();

    assert_eq!(again.to_string(), "This notebook is not waiting any more.");
    assert_eq!(phone.repos.list().await.unwrap().len(), 1);
    assert_eq!(phone.waiting_ids().await, Vec::<String>::new());
}

#[tokio::test]
async fn a_repo_of_the_file_with_an_id_of_another_form_is_not_taken() {
    let sandbox = Sandbox::new(false);
    let phone = Phone::new(&sandbox, "new");
    phone.put(&Made::backup(vec![
        Made::repo("../x", "https://host.invalid/x.git"),
        Made::repo(B, "https://host.invalid/b.git"),
    ]));

    phone.start().await;

    assert_eq!(phone.waiting_ids().await, [B]);
}

#[tokio::test]
async fn a_branch_name_that_cannot_be_used_gives_the_branch_of_the_server() {
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "new");
    let repos: Vec<BackupRepo> = [(A, "HEAD"), (B, "-x")]
        .into_iter()
        .map(|(id, branch)| {
            let mut repo = Made::repo(id, &server.url());
            repo.branch = Some(branch.to_string());
            repo
        })
        .collect();
    phone.put(&Made::backup(repos));
    phone.start().await;

    for id in [A, B] {
        let repo = phone.clone_of(&server.url(), Some(id)).await.unwrap();

        assert_eq!(repo.settings.sync_branch.as_deref(), Some("main"));
    }
}

#[tokio::test]
async fn two_waiting_repos_download_at_once() {
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "new");
    phone.put(&Made::backup(vec![
        Made::repo(A, &server.url()),
        Made::repo(B, &server.url()),
    ]));
    phone.start().await;
    let url = server.url();

    let (one, two) = tokio::join!(phone.clone_of(&url, Some(A)), phone.clone_of(&url, Some(B)));

    assert_ne!(one.unwrap().root, two.unwrap().root);
    assert_eq!(phone.repos.list().await.unwrap().len(), 2);
    assert_eq!(phone.waiting_ids().await, Vec::<String>::new());
}

#[tokio::test]
async fn a_canceled_download_keeps_the_repo_waiting() {
    // It takes the connection and never answers.
    let silent = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!(
        "http://127.0.0.1:{}/r.git",
        silent.local_addr().unwrap().port()
    );
    let sandbox = Sandbox::new(false);
    let phone = Phone::new(&sandbox, "new");
    phone.put(&Made::backup(vec![Made::repo(A, &url)]));
    phone.start().await;

    let (cloned, ()) = tokio::join!(phone.clone_as("one", &url, Some(A)), async {
        tokio::time::sleep(Duration::from_millis(300)).await;
        phone.repos.cancel_clone("one");
    });

    assert_eq!(cloned.unwrap_err().to_string(), "The clone was stopped.");
    assert_eq!(phone.waiting_ids().await, [A]);
    assert_eq!(phone.repos.list().await.unwrap(), []);
}

#[tokio::test]
async fn a_computer_writes_no_waiting_list() {
    let sandbox = Sandbox::new(false);
    let computer = Phone::of(sandbox.path().join("pc"), false);

    computer.repos.remove_waiting(A).await.unwrap();

    assert!(!computer.data.join("waiting.json").exists());
}

#[tokio::test]
async fn a_repo_left_out_for_its_address_is_said_once_with_its_id_only() {
    let logged = Logged::default();
    Logger::install(Box::new(Dispatcher::new(vec![logged.clone()]))).expect("install");
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "old");
    let repo = phone.clone_of(&server.url(), None).await.unwrap();
    let address = format!("https://host.invalid/{TOKEN}/r.git");
    sandbox.git(
        &PathBuf::from(&repo.root),
        &["remote", "set-url", "origin", &address],
    );

    for name in ["Allotment", "Orchard"] {
        phone
            .repos
            .update(&repo.id, name.to_string(), repo.settings.clone())
            .await
            .unwrap();
    }

    let events = logged.0.lock().unwrap();
    let said: Vec<&LogEvent> = events
        .iter()
        .filter(|event| event.message == "a repo is not in the backup, for its address")
        .collect();
    assert_eq!(said.len(), 1);
    assert_eq!(said[0].level, Level::Warn);
    assert_eq!(said[0].fields.as_map().len(), 1, "{:?}", said[0].fields);
    assert_eq!(
        said[0].fields.get("repo_id").and_then(|id| id.as_str()),
        Some(repo.id.as_str())
    );
    assert_eq!(phone.backup().repos.len(), 0);
}

#[tokio::test]
async fn the_color_and_icon_of_a_repo_come_back_from_the_file() {
    let (sandbox, server) = Made::seeded();
    let phone = Phone::new(&sandbox, "new");
    let mut wanted = Made::repo(A, &server.url());
    wanted.dye = Some("Mauve".to_string());
    wanted.icon = Some("plant".to_string());
    // A file of an older version names neither.
    let mut file = serde_json::to_value(Made::backup(vec![
        wanted.clone(),
        Made::repo(B, "https://host.invalid/b.git"),
    ]))
    .unwrap();
    let old = file["repos"][1].as_object_mut().unwrap();
    old.remove("dye");
    old.remove("icon");
    phone.put_text(&file.to_string());
    phone.start().await;

    let waiting = phone.repos.waiting().await.unwrap();
    assert_eq!(waiting.len(), 2);
    assert_eq!(waiting[0].dye.as_deref(), Some("Mauve"));
    assert_eq!(waiting[0].icon.as_deref(), Some("plant"));
    assert_eq!(waiting[1].dye, None);

    let repo = phone.clone_of(&server.url(), Some(A)).await.unwrap();

    assert_eq!(repo.settings.dye.as_deref(), Some("Mauve"));
    assert_eq!(repo.settings.icon.as_deref(), Some("plant"));
    assert_eq!(repo.settings.color, RepoColor::Green);
    let kept = phone.backup().repos;
    let listed = kept.iter().find(|repo| repo.id == A).unwrap();
    assert_eq!(listed.dye.as_deref(), Some("Mauve"));
    assert_eq!(listed.icon.as_deref(), Some("plant"));
}
