use std::fs;
use std::io::Read;

use folium_lib::services::files::{AtomicFile, SourceText};

#[test]
fn a_write_replaces_the_bytes_and_leaves_no_other_file() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.md");

    AtomicFile::write(&file, b"one").unwrap();
    // A reader of the old file keeps the old bytes: the file is never written in place.
    let mut before = fs::File::open(&file).unwrap();
    AtomicFile::write(&file, b"two").unwrap();

    let mut old = Vec::new();
    before.read_to_end(&mut old).unwrap();
    assert_eq!(old, b"one");
    assert_eq!(fs::read(&file).unwrap(), b"two");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[cfg(unix)]
#[test]
fn a_write_keeps_the_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.sh");
    fs::write(&file, b"one").unwrap();
    fs::set_permissions(&file, fs::Permissions::from_mode(0o750)).unwrap();

    AtomicFile::write(&file, b"two").unwrap();

    let mode = fs::metadata(&file).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o750);
}

#[test]
fn a_write_over_a_folder_fails_and_leaves_nothing_behind() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("a.md");
    fs::create_dir(&folder).unwrap();

    assert!(AtomicFile::write(&folder, b"one").is_err());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn a_replace_of_a_file_that_changed_writes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.md");
    fs::write(&file, b"theirs").unwrap();

    let replaced = AtomicFile::replace(&file, b"mine", &SourceText::version_of(b"base"));

    assert!(!replaced.unwrap());
    assert_eq!(fs::read(&file).unwrap(), b"theirs");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}
