use std::fs;

use common::structs::AppSettings;
use common::structs::sync::backend::Author;
use common::traits::SyncBackend;
use folium_lib::services::sync::SyncBackendType;

use super::git::sandbox::Sandbox;
use super::world::World;

struct Typed;

impl Typed {
    fn settings() -> AppSettings {
        AppSettings {
            device_name: "PC".to_string(),
            show_marks: false,
            external_content: false,
            keep_running: true,
            start_with_system: false,
            sync_paused: false,
            relay_address: None,
            ideas_repo: None,
            trusted_folders: Vec::new(),
            author_name: Some("Typed Person".to_string()),
            author_email: Some("typed@example.invalid".to_string()),
            crash_reports: true,
            usage_data: None,
        }
    }
}

// The global git config of the sandbox names "Tester".
#[tokio::test]
async fn a_sync_commits_with_the_name_that_was_typed_and_writes_no_git_config() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    let app = world.app();
    app.repos.set_app_settings(Typed::settings()).await.unwrap();
    let own = world.pc.root.join(".git/config");
    let global = sandbox.path().join("home/.gitconfig");
    let before = (fs::read(&own).unwrap(), fs::read(&global).unwrap());

    fs::write(world.pc.root.join("b.md"), "b\n").unwrap();
    app.sync().await;

    assert_eq!(
        world.pc.git(&["log", "-1", "--format=%an <%ae>"]).trim(),
        "Typed Person <typed@example.invalid>"
    );
    assert_eq!(fs::read(&global).unwrap(), before.1);
    let after = fs::read_to_string(&own).unwrap();
    assert!(
        !after.contains("Typed") && !after.contains("typed@"),
        "{after}"
    );
}

#[tokio::test]
async fn a_name_of_the_repo_itself_goes_first() {
    let sandbox = Sandbox::new(false);
    let world = World::new(&sandbox, &[("a.md", b"a\n")]);
    world.pc.git(&["config", "user.name", "Of The Repo"]);
    world
        .pc
        .git(&["config", "user.email", "repo@example.invalid"]);
    let app = world.app();
    app.repos.set_app_settings(Typed::settings()).await.unwrap();

    fs::write(world.pc.root.join("b.md"), "b\n").unwrap();
    app.sync().await;

    assert_eq!(
        world.pc.git(&["log", "-1", "--format=%an"]).trim(),
        "Of The Repo"
    );
}

#[test]
fn the_git_settings_of_the_system_fill_the_step() {
    let sandbox = Sandbox::new(false);
    let found = SyncBackendType::system_identity();
    assert_eq!(found.name.as_deref(), Some("Tester"));
    assert_eq!(found.email.as_deref(), Some("tester@example.invalid"));

    fs::write(sandbox.path().join("home/.gitconfig"), "[core]\n").unwrap();
    let none = SyncBackendType::system_identity();
    assert_eq!((none.name, none.email), (None, None));
}

// A value in a log line comes from the debug form of what holds it.
#[test]
fn a_name_and_an_email_address_do_not_show_in_debug_output() {
    let found = common::structs::GitIdentity {
        name: Some("Typed Person".to_string()),
        email: Some("typed@example.invalid".to_string()),
    };
    let author = Author {
        name: "Typed Person".to_string(),
        email: "typed@example.invalid".to_string(),
    };

    let shown = format!("{:?} {found:?} {author:?}", Typed::settings());

    assert!(
        !shown.contains("Typed") && !shown.contains("typed@"),
        "{shown}"
    );
}
