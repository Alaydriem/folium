use std::fs::{self, File, FileTimes};
use std::time::{Duration, SystemTime};

use folium_lib::services::files::{AtomicFile, RepoRecovery, SetAside};

use super::fixture::Fixture;

#[test]
fn an_entry_that_a_stop_left_aside_gets_its_name_back() {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir_all(dir.path().join("Box")).unwrap();
    let note = dir.path().join("Box/a-b.md");
    fs::write(&note, b"one").unwrap();
    SetAside::take(&note).unwrap();
    assert!(!note.exists());

    RepoRecovery::run(dir.path());

    assert_eq!(fs::read(&note).unwrap(), b"one");
    assert_eq!(fs::read_dir(dir.path().join("Box")).unwrap().count(), 1);
}

#[test]
fn a_name_that_is_taken_again_gets_a_number() {
    let dir = tempfile::tempdir().unwrap();
    let note = dir.path().join("a.md");
    fs::write(&note, b"old").unwrap();
    SetAside::take(&note).unwrap();
    fs::write(&note, b"new").unwrap();

    RepoRecovery::run(dir.path());

    assert_eq!(fs::read(&note).unwrap(), b"new");
    assert_eq!(fs::read(dir.path().join("a 2.md")).unwrap(), b"old");
}

#[tokio::test(flavor = "multi_thread")]
async fn opening_a_repo_removes_only_old_temporary_files_of_its_own() {
    let fixture = Fixture::new();
    let prefix = AtomicFile::TEMP_PREFIX;
    let old = format!("{prefix}0b0f8f6e-4a57-4a53-9a3e-0d0c6f0f3a11");
    let young = format!("{prefix}1b0f8f6e-4a57-4a53-9a3e-0d0c6f0f3a11");
    let foreign = format!("{prefix}notes.md");
    let two_days_ago = SystemTime::now() - Duration::from_secs(2 * 24 * 60 * 60);
    for name in [&old, &young, &foreign] {
        fixture.write(name, b"x");
    }
    for name in [&old, &foreign] {
        let file = File::options()
            .write(true)
            .open(fixture.on_disk(name))
            .unwrap();
        file.set_times(FileTimes::new().set_modified(two_days_ago))
            .unwrap();
    }

    fixture.files.start().await;

    assert_eq!(fixture.names(), [young, foreign]);
}

// A synced repo can bring a file or a folder with any name.
#[tokio::test(flavor = "multi_thread")]
async fn a_git_folder_never_gets_its_name_back() {
    let fixture = Fixture::new();
    let foreign = [
        "sub/.folium-move-aaaaaaaa-.GIT/config",
        "sub/.folium-move-bbbbbbbb-.git/config",
    ];
    for path in foreign {
        fixture.write(path, b"x");
    }

    fixture.files.start().await;

    assert_eq!(fixture.names(), foreign);
}
