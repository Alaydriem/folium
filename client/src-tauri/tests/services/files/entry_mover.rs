use std::fs;

use folium_lib::services::files::EntryMover;

#[test]
fn a_move_never_takes_the_place_of_another_entry() {
    let dir = tempfile::tempdir().unwrap();
    let (from, to) = (dir.path().join("a.md"), dir.path().join("b.md"));
    fs::write(&from, b"mine").unwrap();
    fs::write(&to, b"theirs").unwrap();

    assert!(EntryMover::move_entry(&from, &to).is_err());
    assert_eq!(fs::read(&from).unwrap(), b"mine");
    assert_eq!(fs::read(&to).unwrap(), b"theirs");
}

#[test]
fn a_change_of_only_the_letter_case_is_a_rename() {
    let dir = tempfile::tempdir().unwrap();
    let from = dir.path().join("plan.md");
    fs::write(&from, b"one").unwrap();

    EntryMover::move_entry(&from, &dir.path().join("Plan.md")).unwrap();

    let names: Vec<_> = fs::read_dir(dir.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(names, ["Plan.md"]);
}

// The target does not exist when the move starts. Another program makes it while the move
// waits for the source.
#[cfg(windows)]
#[test]
fn a_target_made_while_the_source_is_held_is_not_replaced() {
    use std::os::windows::fs::OpenOptionsExt;
    use std::time::Duration;

    let dir = tempfile::tempdir().unwrap();
    let (from, to) = (dir.path().join("a.md"), dir.path().join("b.md"));
    fs::write(&from, b"mine").unwrap();
    let held = fs::File::options()
        .read(true)
        .share_mode(1)
        .open(&from)
        .unwrap();
    let target = to.clone();
    let other = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(100));
        fs::write(target, b"theirs").unwrap();
        std::thread::sleep(Duration::from_millis(100));
        drop(held);
    });

    let moved = EntryMover::move_entry(&from, &to);
    other.join().unwrap();

    assert!(moved.is_err());
    assert_eq!(fs::read(&from).unwrap(), b"mine");
    assert_eq!(fs::read(&to).unwrap(), b"theirs");
}

#[test]
fn a_move_by_copy_takes_a_folder_whole() {
    let dir = tempfile::tempdir().unwrap();
    let (from, to) = (dir.path().join("Box"), dir.path().join("Other"));
    fs::create_dir_all(from.join("In")).unwrap();
    fs::write(from.join("In/a.md"), b"a").unwrap();

    EntryMover::move_across(&from, &to).unwrap();

    assert_eq!(fs::read(to.join("In/a.md")).unwrap(), b"a");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn a_copy_that_finds_its_target_taken_removes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let (from, to) = (dir.path().join("a.md"), dir.path().join("b.md"));
    fs::write(&from, b"mine").unwrap();
    fs::write(&to, b"theirs").unwrap();

    assert!(EntryMover::move_across(&from, &to).is_err());
    assert_eq!(fs::read(&from).unwrap(), b"mine");
    assert_eq!(fs::read(&to).unwrap(), b"theirs");
}

// A program that has the file open saves into it while the move waits. That text must be in the
// copy, not removed with the old file.
#[cfg(windows)]
#[test]
fn a_save_during_a_move_by_copy_is_not_lost() {
    use std::io::Write;
    use std::os::windows::fs::OpenOptionsExt;
    use std::time::Duration;

    let dir = tempfile::tempdir().unwrap();
    let (from, to) = (dir.path().join("a.md"), dir.path().join("b.md"));
    fs::write(&from, b"old").unwrap();
    let mut held = fs::File::options()
        .write(true)
        .share_mode(3)
        .open(&from)
        .unwrap();
    let other = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(200));
        held.write_all(b"new text").unwrap();
    });

    EntryMover::move_across(&from, &to).unwrap();
    other.join().unwrap();

    assert_eq!(fs::read(&to).unwrap(), b"new text");
    assert!(!from.exists());
}

// A program that opened the file before the move can write into it at any later time.
#[cfg(windows)]
#[test]
#[ignore = "known gap"]
fn a_move_by_copy_stops_while_a_program_has_the_file_open() {
    let dir = tempfile::tempdir().unwrap();
    let (from, to) = (dir.path().join("a.md"), dir.path().join("b.md"));
    fs::write(&from, b"old").unwrap();
    // This handle lets others read, write and delete.
    let held = fs::File::options().write(true).open(&from).unwrap();

    let moved = EntryMover::move_across(&from, &to);
    drop(held);

    let error = moved.expect_err("the file is open").to_string();
    assert!(error.contains("open"), "{error}");
    assert_eq!(fs::read(&from).unwrap(), b"old");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

// Another program changes a copy before the move ends. The old files must stay.
#[test]
fn a_move_by_copy_keeps_the_source_when_a_copy_differs() {
    let dir = tempfile::tempdir().unwrap();
    let (from, to) = (dir.path().join("Box"), dir.path().join("Other"));
    fs::create_dir(&from).unwrap();
    for number in 0..300 {
        fs::write(from.join(format!("{number:03}.md")), b"one").unwrap();
    }
    let first = to.join("000.md");
    let other = std::thread::spawn(move || {
        while !first.exists() {
            std::thread::yield_now();
        }
        fs::write(first, b"changed").unwrap();
    });

    let moved = EntryMover::move_across(&from, &to);
    other.join().unwrap();

    assert!(moved.is_err());
    assert_eq!(fs::read(from.join("000.md")).unwrap(), b"one");
    assert_eq!(fs::read_dir(&from).unwrap().count(), 300);
    assert!(!to.exists());
}
