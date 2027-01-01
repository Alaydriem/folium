use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use common::request::AddRepo;
use common::structs::{AppEvent, AppSettings, RepoColor};
use folium_lib::services::reports::Installation;

use super::moved_app::MovedApp;
use crate::services::files::fixture::Fixture;

#[tokio::test]
async fn a_missing_root_is_marked_and_stops_nothing() {
    let fixture = Fixture::new();
    assert!(!fixture.repos.list().await.unwrap()[0].missing);

    fs::remove_dir_all(&fixture.root).unwrap();

    let repos = fixture.repos.list().await.unwrap();
    assert_eq!(repos.len(), 1);
    assert!(repos[0].missing);
    assert_eq!(fixture.repos.root(Fixture::REPO).unwrap(), fixture.root);
}

#[tokio::test]
async fn a_root_inside_or_around_another_repo_is_refused() {
    let fixture = Fixture::new();
    let inner = fixture.root.join("Inner");
    fs::create_dir_all(&inner).unwrap();

    for root in [&inner, &fixture.root, &fixture.dir.path().to_path_buf()] {
        let root = root.to_string_lossy().into_owned();
        for request in [
            AddRepo::Open {
                root: root.clone(),
                sync: false,
                make: false,
            },
            AddRepo::New {
                root: Some(root.clone()),
                name: None,
                dye: None,
                icon: None,
            },
            AddRepo::Clone {
                url: "https://example.invalid/a.git".to_string(),
                root: Some(root.clone()),
                token: None,
                clone_id: String::new(),
                sync: false,
                waiting: None,
            },
        ] {
            let error = fixture.repos.add(request).await.unwrap_err().to_string();
            assert!(error.contains("another notebook of the list"), "{error}");
        }
    }
    assert_eq!(fixture.repos.list().await.unwrap().len(), 1);
}

#[tokio::test]
async fn a_changed_repo_is_kept() {
    let fixture = Fixture::new();
    let mut settings = fixture.repos.get(Fixture::REPO).await.unwrap().settings;
    settings.color = RepoColor::Green;
    settings.inbox_folder = "Ideas".to_string();

    let updated = fixture
        .repos
        .update(Fixture::REPO, "Garden".to_string(), settings.clone())
        .await
        .unwrap();

    assert_eq!(updated.name, "Garden");
    assert_eq!(fixture.repos.get(Fixture::REPO).await.unwrap(), updated);
    assert_eq!(updated.settings, settings);

    settings.inbox_folder = "../out".to_string();
    let refused = fixture
        .repos
        .update(Fixture::REPO, "Garden".to_string(), settings)
        .await;
    assert!(refused.is_err());
}

#[tokio::test]
async fn a_removed_repo_leaves_its_files() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"a");

    fixture.repos.remove(Fixture::REPO).await.unwrap();

    assert_eq!(fixture.repos.list().await.unwrap(), []);
    assert!(fixture.repos.root(Fixture::REPO).is_err());
    assert_eq!(fixture.read("A.md"), b"a");
}

#[tokio::test]
async fn app_settings_are_kept() {
    let fixture = Fixture::new();
    assert!(!fixture.repos.app_settings().await.unwrap().show_marks);
    let settings = AppSettings {
        device_name: "Desk".to_string(),
        show_marks: true,
        external_content: false,
        keep_running: false,
        start_with_system: true,
        sync_paused: false,
        relay_address: None,
        ideas_repo: None,
        trusted_folders: Vec::new(),
        author_name: Some("A".to_string()),
        author_email: None,
        crash_reports: false,
        usage_data: Some(true),
    };

    fixture
        .repos
        .set_app_settings(settings.clone())
        .await
        .unwrap();

    assert_eq!(fixture.repos.app_settings().await.unwrap(), settings);
}

// An install from before the two settings, and one with no settings file yet.
#[tokio::test]
async fn folium_keeps_running_and_does_not_start_by_itself_unless_told() {
    let fixture = Fixture::new();
    let fresh = fixture.repos.app_settings().await.unwrap();
    assert!(fresh.keep_running);
    assert!(!fresh.start_with_system);

    let old = r#"{"device_name":"Desk","show_marks":false,"author_name":null,"author_email":null}"#;
    fs::write(fixture.data.join("settings.json"), old).unwrap();

    let read = fixture.repos.app_settings().await.unwrap();
    assert!(read.keep_running);
    assert!(!read.start_with_system);
}

#[tokio::test]
async fn settings_of_an_older_version_send_crashes_and_no_usage() {
    let fixture = Fixture::new();
    let fresh = fixture.repos.app_settings().await.unwrap();
    assert!(fresh.crash_reports);
    assert_eq!(fresh.usage_data, None);

    let old = r#"{"device_name":"Desk","show_marks":false,"author_name":null,"author_email":null}"#;
    fs::write(fixture.data.join("settings.json"), old).unwrap();

    let read = fixture.repos.app_settings().await.unwrap();
    assert!(read.crash_reports);
    assert_eq!(read.usage_data, None);
}

// A new phone is asked again and gets an ID of its own.
#[tokio::test]
async fn the_backup_holds_neither_choice_nor_id() {
    let fixture = Fixture::new();
    fixture.repos.back_up(true);
    let id = Installation::new(fixture.data.clone()).id();
    let settings = AppSettings {
        crash_reports: false,
        usage_data: Some(true),
        ..AppSettings::default()
    };

    fixture.repos.set_app_settings(settings).await.unwrap();

    let backup = fs::read_to_string(fixture.data.join("backup").join("folium.json")).unwrap();
    for kept_out in ["crash_reports", "usage_data", &id] {
        assert!(!backup.contains(kept_out), "{kept_out}: {backup}");
    }
}

#[tokio::test]
async fn a_damaged_repo_list_is_not_replaced() {
    let fixture = Fixture::new();
    let file = fixture.data.join("repos.json");
    fs::write(&file, b"{ not a list").unwrap();

    assert!(fixture.repos.list().await.is_err());
    assert!(fixture.repos.remove(Fixture::REPO).await.is_err());
    assert_eq!(fs::read(&file).unwrap(), b"{ not a list");
}

#[tokio::test]
async fn a_token_is_kept_for_a_repo_of_the_list_only() {
    let fixture = Fixture::new();
    let repos = &fixture.repos;

    let token = Some("made-up".to_string());
    repos.set_token(Fixture::REPO, token.clone()).await.unwrap();
    assert_eq!(fixture.tokens.get(Fixture::REPO).unwrap(), token);

    repos.set_token(Fixture::REPO, None).await.unwrap();
    assert_eq!(fixture.tokens.get(Fixture::REPO).unwrap(), None);
    assert!(repos.set_token("other", token).await.is_err());
}

#[tokio::test]
async fn a_change_of_the_list_is_told() {
    let fixture = Fixture::new();
    let settings = fixture.repos.get(Fixture::REPO).await.unwrap().settings;
    let mut events = fixture.events.subscribe();
    let repo_id = Fixture::REPO.to_string();

    fixture
        .repos
        .update(Fixture::REPO, "Garden".to_string(), settings)
        .await
        .unwrap();
    fixture.repos.remove(Fixture::REPO).await.unwrap();

    let updated = AppEvent::RepoUpdated {
        repo_id: repo_id.clone(),
    };
    assert_eq!(events.try_recv().unwrap(), updated);
    assert_eq!(
        events.try_recv().unwrap(),
        AppEvent::RepoRemoved { repo_id }
    );
}

#[tokio::test]
async fn a_folder_that_is_added_again_gets_its_id_and_trash_back() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"a");
    let item = fixture
        .trash
        .add(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();
    fixture.repos.remove(Fixture::REPO).await.unwrap();

    git2::Repository::init(&fixture.root).unwrap();
    let root = fixture.root.to_string_lossy().into_owned();
    let added = fixture
        .repos
        .add(AddRepo::Open {
            root,
            sync: false,
            make: false,
        })
        .await
        .unwrap();

    assert_eq!(added.id, Fixture::REPO);
    assert_eq!(fixture.trash.list(&added.id).await.unwrap(), [item]);
}

// A drive that is away at the time of removal gives the path in its plain form.
#[tokio::test]
#[ignore = "known gap"]
async fn the_plain_form_of_a_root_finds_the_former_id() {
    let fixture = Fixture::new();
    fixture.repos.remove(Fixture::REPO).await.unwrap();
    let plain = fixture.root.to_string_lossy().into_owned();
    let key = if cfg!(windows) {
        plain.to_lowercase()
    } else {
        plain.clone()
    };
    let removed = BTreeMap::from([(key, "former")]);
    let bytes = serde_json::to_vec(&removed).unwrap();
    fs::write(fixture.data.join("removed.json"), bytes).unwrap();
    git2::Repository::init(&fixture.root).unwrap();

    let added = fixture
        .repos
        .add(AddRepo::Open {
            root: plain,
            sync: false,
            make: false,
        })
        .await
        .unwrap();

    assert_eq!(added.id, "former");
}

#[tokio::test]
async fn a_repo_in_the_data_folder_survives_a_move() {
    let mut app = MovedApp::new();
    let added = app.add_own().await;

    app.move_to("second");

    let repo = app.service().get(&added.id).await.unwrap();
    assert!(!repo.missing);
    assert!(Path::new(&repo.root).starts_with(&app.data));
}

#[tokio::test]
async fn an_own_repo_is_stored_relative() {
    let app = MovedApp::new();
    let added = app.add_own().await;

    let stored: serde_json::Value = serde_json::from_str(&app.text("repos.json")).unwrap();

    assert_eq!(stored[0]["root"], format!("repos/{}/Notes", added.id));
    assert!(Path::new(&added.root).is_absolute());
}

#[tokio::test]
async fn an_old_full_path_is_found_in_the_new_data_folder() {
    for old in [
        "/old/place/repos/test/Notes",
        r"C:\old\place\repos\test\Notes",
    ] {
        let app = MovedApp::new();
        app.write_list(old);
        let gone = app.service().get("test").await.unwrap();
        assert!(gone.missing);
        assert_eq!(gone.root, old);

        let own = app.data.join("repos").join("test").join("Notes");
        fs::create_dir_all(&own).unwrap();

        let found = app.service().get("test").await.unwrap();
        assert!(!found.missing);
        assert_eq!(Path::new(&found.root), own);
    }
}

#[tokio::test]
async fn a_repo_in_another_place_keeps_its_full_path() {
    let app = MovedApp::new();
    let root = app.dir.path().join("Garden");
    let root = root.to_string_lossy().into_owned();
    let request = AddRepo::New {
        root: Some(root.clone()),
        name: None,
        dye: None,
        icon: None,
    };

    app.service().add(request).await.unwrap();

    let stored: serde_json::Value = serde_json::from_str(&app.text("repos.json")).unwrap();
    assert_eq!(stored[0]["root"], root);
}

#[tokio::test]
async fn a_path_that_leaves_the_data_folder_is_refused() {
    for stored in ["repos/../../x", "../repos/test/Notes", ""] {
        let app = MovedApp::new();
        app.write_list(stored);
        let before = app.text("repos.json");

        assert!(app.service().list().await.is_err(), "{stored}");
        assert!(app.service().remove("test").await.is_err(), "{stored}");
        assert_eq!(app.text("repos.json"), before);
    }
}

#[tokio::test]
async fn a_removed_own_repo_gets_its_id_back_after_a_move() {
    let mut app = MovedApp::new();
    let added = app.add_own().await;
    app.service().remove(&added.id).await.unwrap();

    app.move_to("second");

    let root = app.data.join("repos").join(&added.id).join("Notes");
    let root = root.to_string_lossy().into_owned();
    let again = app
        .service()
        .add(AddRepo::Open {
            root,
            sync: false,
            make: false,
        })
        .await
        .unwrap();
    assert_eq!(again.id, added.id);
}

#[tokio::test]
async fn an_old_key_of_a_removed_repo_is_still_found() {
    let app = MovedApp::new();
    let root = app.data.join("repos").join("test").join("Notes");
    git2::Repository::init(&root).unwrap();
    let old = BTreeMap::from([("/old/place/repos/test/Notes", "former")]);
    let bytes = serde_json::to_vec(&old).unwrap();
    fs::write(app.data.join("removed.json"), bytes).unwrap();

    let root = root.to_string_lossy().into_owned();
    let added = app
        .service()
        .add(AddRepo::Open {
            root,
            sync: false,
            make: false,
        })
        .await
        .unwrap();

    assert_eq!(added.id, "former");
}

// Elsewhere this is an ordinary name inside the data folder.
#[cfg(windows)]
#[tokio::test]
async fn a_drive_inside_a_stored_path_is_refused() {
    for stored in ["repos/C:/x", "repos/test/C:"] {
        let app = MovedApp::new();
        app.write_list(stored);

        assert!(app.service().list().await.is_err(), "{stored}");
    }
}

// A list from a later version: it names a color and a value that this version does not know.
#[tokio::test]
async fn what_a_later_version_saved_stays_in_the_list() {
    let fixture = Fixture::new();
    let file = fixture.data.join("repos.json");
    let read =
        || -> serde_json::Value { serde_json::from_slice(&fs::read(&file).unwrap()).unwrap() };
    let mut list = read();
    list[0]["settings"]["dye"] = "Mauve".into();
    list[0]["settings"]["later"] = serde_json::json!({ "rows": 3 });
    fs::write(&file, serde_json::to_vec(&list).unwrap()).unwrap();

    let mut settings = fixture.repos.get(Fixture::REPO).await.unwrap().settings;
    assert_eq!(settings.dye.as_deref(), Some("Mauve"));
    settings.inbox_folder = "Ideas".to_string();
    // A page that does not carry the value back.
    settings.other.clear();
    fixture
        .repos
        .update(Fixture::REPO, "Garden".to_string(), settings)
        .await
        .unwrap();

    let kept = &read()[0]["settings"];
    assert_eq!(kept["inbox_folder"], "Ideas");
    assert_eq!(kept["dye"], "Mauve");
    assert_eq!(kept["later"]["rows"], 3);
}

#[tokio::test]
async fn a_new_color_leaves_an_older_version_one_that_it_knows() {
    let fixture = Fixture::new();
    let mut settings = fixture.repos.get(Fixture::REPO).await.unwrap().settings;
    settings.dye = Some("Teal".to_string());
    settings.icon = Some("plant".to_string());

    fixture
        .repos
        .update(Fixture::REPO, "Garden".to_string(), settings)
        .await
        .unwrap();

    let file = fs::read(fixture.data.join("repos.json")).unwrap();
    let list: serde_json::Value = serde_json::from_slice(&file).unwrap();
    assert_eq!(list[0]["settings"]["color"], "Blue");
    assert_eq!(list[0]["settings"]["dye"], "Teal");
    assert_eq!(list[0]["settings"]["icon"], "plant");
}
