use crate::services::links::links_fixture::LinksFixture;
use std::fs::{self, File, FileTimes};
use std::time::{Duration, SystemTime};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use common::request::MergeRequest;
use common::response::SaveOutcome;
use common::structs::{AppEvent, ChangeSource, LineEnd};

use super::fixture::Fixture;
use super::outside::Outside;
use super::text_case::TextCase;

#[tokio::test]
async fn no_edits_writes_nothing() {
    let fixture = Fixture::new();
    let old = SystemTime::now() - Duration::from_secs(3600);
    for case in TextCase::all() {
        fixture.write("Note.md", &case.bytes);
        let file = File::options()
            .write(true)
            .open(fixture.on_disk("Note.md"))
            .unwrap();
        file.set_times(FileTimes::new().set_modified(old)).unwrap();
        drop(file);
        let before = fs::metadata(fixture.on_disk("Note.md")).unwrap();

        let outcome = fixture.save("Note.md", vec![]).await.unwrap();

        let after = fs::metadata(fixture.on_disk("Note.md")).unwrap();
        assert!(
            matches!(outcome, SaveOutcome::Saved { .. }),
            "{}",
            case.name
        );
        assert_eq!(fixture.read("Note.md"), case.bytes, "{}", case.name);
        assert_eq!(
            after.modified().unwrap(),
            before.modified().unwrap(),
            "{}",
            case.name
        );
    }
}

#[tokio::test]
async fn one_word_edit_changes_only_that_word() {
    let fixture = Fixture::new();
    for case in TextCase::all() {
        fixture.write("Note.md", &case.bytes);
        let text = fixture.text("Note.md").await;
        assert!(!text.contains('\r') && !text.starts_with('\u{feff}'));

        // The second word follows an emoji, so its UTF-16 offset is not its character offset.
        for (old, new) in [("crème", "Creme"), ("pots", "beds"), ("last", "final")] {
            fixture.write("Note.md", &case.bytes);
            let edit = Fixture::replace(&text, old, new);
            fixture.save("Note.md", vec![edit]).await.unwrap();
            assert_eq!(
                fixture.read("Note.md"),
                case.with(old, new),
                "{}",
                case.name
            );
        }
    }
}

#[tokio::test]
async fn one_letter_in_code_leaves_every_other_byte() {
    let fixture = Fixture::new();
    fixture.write("Tools/water.py", b"DRY_DAYS = 3\r\nprint(DRY_DAYS)");
    let text = fixture.text("Tools/water.py").await;

    let edit = Fixture::replace(&text, "3", "4");
    fixture.save("Tools/water.py", vec![edit]).await.unwrap();

    assert_eq!(
        fixture.read("Tools/water.py"),
        b"DRY_DAYS = 4\r\nprint(DRY_DAYS)"
    );
}

#[tokio::test]
async fn new_line_uses_the_line_end_of_the_line_before() {
    let fixture = Fixture::new();
    for case in TextCase::all() {
        let [first, second, _] = case.ends;

        // At the end of a line, the new break is the same as the one that the line has.
        fixture.write("Note.md", &case.bytes);
        let text = fixture.text("Note.md").await;
        let at = Fixture::replace(&text, "crème", "crème\nnew");
        fixture.save("Note.md", vec![at]).await.unwrap();
        assert_eq!(
            fixture.read("Note.md"),
            case.with("crème", &format!("crème{first}new")),
            "{}",
            case.name
        );

        // Inside a line, it is the same as the break of the line before.
        fixture.write("Note.md", &case.bytes);
        let edit = Fixture::replace(&text, " the ", "\nthe\n");
        fixture.save("Note.md", vec![edit]).await.unwrap();
        let expected = case.with(" the ", &format!("{first}the{first}"));
        assert_eq!(fixture.read("Note.md"), expected, "{}", case.name);

        fixture.write("Note.md", &case.bytes);
        let edit = Fixture::replace(&text, "pots", "pots\nnew");
        fixture.save("Note.md", vec![edit]).await.unwrap();
        let expected = format!("pots{second}new");
        assert_eq!(
            fixture.read("Note.md"),
            case.with("pots", &expected),
            "{}",
            case.name
        );
    }
}

#[tokio::test]
async fn a_file_with_no_line_end_gets_lf() {
    let fixture = Fixture::new();
    fixture.write("Note.md", b"one");
    let edit = Fixture::edit(3, 3, "\ntwo");
    fixture.save("Note.md", vec![edit]).await.unwrap();
    assert_eq!(fixture.read("Note.md"), b"one\ntwo");
}

#[tokio::test]
async fn an_edit_that_joins_or_splits_lines_keeps_every_line() {
    let fixture = Fixture::new();
    // Before, edit, after. A CRLF is one unit of the document text.
    let cases: [(&str, u32, u32, &str, &str); 6] = [
        ("a\r\nb", 1, 2, "", "ab"),
        ("a\r\nb", 2, 2, "x\n", "a\r\nx\r\nb"),
        ("a\r\nb", 1, 1, "\n", "a\r\n\r\nb"),
        // Without the extra LF, the CR and the LF would become one line end.
        ("a\rb\n", 2, 3, "", "a\r\n\n"),
        ("a\rx\nb", 2, 3, "", "a\r\n\nb"),
        ("a\nb\rc", 5, 5, "\nd", "a\nb\rc\rd"),
    ];
    for (before, from, to, insert, after) in cases {
        fixture.write("Note.md", before.as_bytes());
        let edit = Fixture::edit(from, to, insert);
        fixture.save("Note.md", vec![edit]).await.unwrap();
        assert_eq!(fixture.read("Note.md"), after.as_bytes(), "{before:?}");
    }
}

#[tokio::test]
async fn edits_that_do_not_fit_the_text_are_refused() {
    let fixture = Fixture::new();
    let bytes = "ab 🌿 cd\n".as_bytes();
    fixture.write("Note.md", bytes);
    let refused = [
        vec![Fixture::edit(0, 99, "")],
        vec![Fixture::edit(99, 99, "x")],
        vec![Fixture::edit(3, 1, "")],
        vec![Fixture::edit(0, 2, "x"), Fixture::edit(1, 3, "y")],
        vec![Fixture::edit(3, 3, "x"), Fixture::edit(0, 1, "y")],
        // Offset 4 is between the two halves of the emoji.
        vec![Fixture::edit(4, 4, "x")],
        vec![Fixture::edit(3, 4, "")],
    ];
    for edits in refused {
        assert!(
            fixture.save("Note.md", edits.clone()).await.is_err(),
            "{edits:?}"
        );
        assert_eq!(fixture.read("Note.md"), bytes);
    }
}

#[tokio::test]
async fn disk_change_is_reported_and_not_overwritten() {
    let fixture = Fixture::new();
    fixture.write("Note.md", b"one\r\n");
    let opened = fixture
        .files
        .open(Fixture::REPO, Fixture::path("Note.md"))
        .await
        .unwrap();
    fixture.write("Note.md", b"two\r\n");

    let edit = Fixture::edit(0, 3, "mine");
    let outcome = fixture
        .save_from("Note.md", opened.version, vec![edit])
        .await
        .unwrap();

    let SaveOutcome::DiskChanged { document } = outcome else {
        panic!("the save went through");
    };
    assert_eq!(document.text, "two\n");
    assert_eq!(fixture.read("Note.md"), b"two\r\n");
}

#[tokio::test]
async fn merge_keeps_both_when_same_line_changed() {
    let fixture = Fixture::new();
    fixture.write("Notes/Plan.md", b"\xef\xbb\xbfone\r\ntheirs\r\n");

    let request = MergeRequest {
        path: Fixture::path("Notes/Plan.md"),
        base_text: "one\ntwo\n".to_string(),
        my_text: "one\nmine\n".to_string(),
        line_end: LineEnd::Lf,
        bom: false,
    };
    let outcome = fixture.files.merge(Fixture::REPO, request).await.unwrap();

    assert_eq!(
        fixture.read("Notes/Plan.md"),
        b"\xef\xbb\xbfone\r\nmine\r\n"
    );
    let beside = outcome.kept_beside.expect("the other text is kept");
    assert!(
        beside.starts_with("Notes/Plan (from other device, ") && beside.ends_with(").md"),
        "{beside}"
    );
    assert_eq!(fixture.read(&beside), b"\xef\xbb\xbfone\r\ntheirs\r\n");
    assert_eq!(outcome.document.text, "one\nmine\n");
}

#[tokio::test]
async fn merge_of_different_lines_is_clean_and_keeps_line_ends() {
    let fixture = Fixture::new();
    fixture.write("Plan.md", b"one\r\ntwo\nthree\rfour\r\nTHEIRS\n");

    let request = MergeRequest {
        path: Fixture::path("Plan.md"),
        base_text: "one\ntwo\nthree\nfour\nfive\n".to_string(),
        my_text: "one\nTWO\nthree\nfour\nfive\n".to_string(),
        line_end: LineEnd::Lf,
        bom: false,
    };
    let outcome = fixture.files.merge(Fixture::REPO, request).await.unwrap();

    assert_eq!(outcome.kept_beside, None);
    assert_eq!(
        fixture.read("Plan.md"),
        b"one\r\nTWO\nthree\rfour\r\nTHEIRS\n"
    );
    assert_eq!(fixture.names(), ["Plan.md"]);
}

#[tokio::test]
async fn merge_brings_back_a_note_that_was_deleted() {
    let fixture = Fixture::new();
    let request = MergeRequest {
        path: Fixture::path("Gone.md"),
        base_text: "one\n".to_string(),
        my_text: "one\ntwo\n".to_string(),
        line_end: LineEnd::Lf,
        bom: false,
    };
    fixture.files.merge(Fixture::REPO, request).await.unwrap();
    assert_eq!(fixture.read("Gone.md"), b"one\ntwo\n");
}

#[tokio::test]
async fn a_save_of_a_note_that_went_away_says_so_and_makes_no_file() {
    let fixture = Fixture::new();
    fixture.write("Beds/Peas.md", b"one\n");
    let opened = fixture
        .files
        .open(Fixture::REPO, Fixture::path("Beds/Peas.md"))
        .await
        .unwrap();
    // A folder that goes away takes the note with it.
    fs::remove_dir_all(fixture.on_disk("Beds")).unwrap();

    let outcome = fixture
        .save_from(
            "Beds/Peas.md",
            opened.version,
            vec![Fixture::edit(0, 3, "two")],
        )
        .await;

    assert!(matches!(outcome, Ok(SaveOutcome::Missing)), "{outcome:?}");
    assert!(!fixture.on_disk("Beds").exists());

    let request = MergeRequest {
        path: Fixture::path("Beds/Peas.md"),
        base_text: "one\n".to_string(),
        my_text: "two\n".to_string(),
        line_end: LineEnd::Lf,
        bom: false,
    };
    fixture.files.merge(Fixture::REPO, request).await.unwrap();
    assert_eq!(fixture.read("Beds/Peas.md"), b"two\n");
}

#[tokio::test]
async fn not_utf8_opens_read_only() {
    let fixture = Fixture::new();
    let bytes = b"caf\xe9\r\n";
    fixture.write("Old.md", bytes);

    let document = fixture
        .files
        .open(Fixture::REPO, Fixture::path("Old.md"))
        .await
        .unwrap();

    assert!(document.read_only.is_some());
    assert!(fixture.save("Old.md", vec![]).await.is_err());
    let edit = Fixture::edit(0, 1, "C");
    assert!(fixture.save("Old.md", vec![edit]).await.is_err());
    assert_eq!(fixture.read("Old.md"), bytes);
}

#[tokio::test]
async fn a_read_only_file_is_not_replaced() {
    let fixture = Fixture::new();
    fixture.write("Note.md", b"one");
    let file = fixture.on_disk("Note.md");
    let mut permissions = fs::metadata(&file).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&file, permissions.clone()).unwrap();

    let document = fixture
        .files
        .open(Fixture::REPO, Fixture::path("Note.md"))
        .await
        .unwrap();
    let saved = fixture
        .save("Note.md", vec![Fixture::edit(0, 1, "O")])
        .await;

    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    fs::set_permissions(&file, permissions).unwrap();
    assert!(document.read_only.is_some());
    assert!(saved.is_err());
    assert_eq!(fixture.read("Note.md"), b"one");
}

#[cfg(windows)]
#[tokio::test]
async fn failed_write_leaves_old_file() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = Fixture::new();
    fixture.write("Note.md", b"one\r\n");
    // Another program lets us write into the file, but not replace it.
    let held = File::options()
        .read(true)
        .share_mode(3)
        .open(fixture.on_disk("Note.md"))
        .unwrap();

    let saved = fixture
        .save("Note.md", vec![Fixture::edit(0, 1, "O")])
        .await;
    drop(held);

    let error = saved.expect_err("the file is held").to_string();
    assert!(error.contains("another program"), "{error}");
    assert_eq!(fixture.read("Note.md"), b"one\r\n");
    assert_eq!(fixture.names(), ["Note.md"]);
}

#[cfg(unix)]
#[tokio::test]
async fn failed_write_leaves_old_file() {
    use std::os::unix::fs::PermissionsExt;

    let fixture = Fixture::new();
    fixture.write("Note.md", b"one\r\n");
    let locked = fs::Permissions::from_mode(0o555);
    fs::set_permissions(&fixture.root, locked).unwrap();

    let saved = fixture
        .save("Note.md", vec![Fixture::edit(0, 1, "O")])
        .await;

    fs::set_permissions(&fixture.root, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(saved.is_err());
    assert_eq!(fixture.read("Note.md"), b"one\r\n");
    assert_eq!(fixture.names(), ["Note.md"]);
}

#[cfg(windows)]
#[tokio::test(flavor = "multi_thread")]
async fn a_save_waits_for_a_short_lock() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = Fixture::new();
    fixture.write("Note.md", b"one");
    let held = File::options()
        .read(true)
        .share_mode(1)
        .open(fixture.on_disk("Note.md"))
        .unwrap();
    let release = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(300));
        drop(held);
    });

    let saved = fixture
        .save("Note.md", vec![Fixture::edit(0, 1, "O")])
        .await;
    release.join().unwrap();

    assert!(saved.is_ok(), "{saved:?}");
    assert_eq!(fixture.read("Note.md"), b"One");
}

#[tokio::test]
async fn a_link_out_of_the_repo_is_not_followed() {
    let fixture = Fixture::new();
    let outside = fixture.dir.path().join("outside");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("Secret.md"), b"secret").unwrap();
    let link = fixture.root.join("Out");
    #[cfg(windows)]
    {
        let made = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .arg(&link)
            .arg(&outside)
            .output()
            .unwrap();
        assert!(made.status.success());
    }
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, &link).unwrap();

    let secret = Fixture::path("Out/Secret.md");
    let files = &fixture.files;
    let repo = Fixture::REPO;
    assert!(files.open(repo, secret.clone()).await.is_err());
    assert!(files.absolute(repo, secret.clone()).await.is_err());
    assert!(files.delete(repo, secret.clone()).await.is_err());
    assert!(files.duplicate(repo, secret.clone()).await.is_err());
    let out = Some(Fixture::path("Out"));
    assert!(files.create(repo, out, "New".to_string()).await.is_err());
    let moved = files.rename(repo, secret, Fixture::path("Taken.md")).await;
    assert!(moved.is_err());
    let tree = files.tree(repo).await.unwrap();
    assert!(tree.iter().all(|entry| !entry.path.starts_with("Out")));
    assert_eq!(fs::read(outside.join("Secret.md")).unwrap(), b"secret");
    assert_eq!(fs::read_dir(&outside).unwrap().count(), 1);
}

#[tokio::test]
async fn a_missing_repo_folder_is_not_made_again() {
    let fixture = Fixture::new();
    fs::remove_dir_all(&fixture.root).unwrap();
    let made = fixture
        .files
        .create(Fixture::REPO, None, "New".to_string())
        .await;
    assert!(made.is_err());
    assert!(!fixture.root.exists());
}

#[tokio::test]
async fn a_new_note_or_folder_never_takes_a_used_name() {
    let fixture = Fixture::new();
    let files = &fixture.files;
    let repo = Fixture::REPO;
    fixture.write("Plan.md", b"kept");

    let second = files.create(repo, None, "Plan".to_string()).await.unwrap();
    let folder = files.create_folder(repo, None, "Box".to_string()).await;
    let again = files.create_folder(repo, None, "Box".to_string()).await;
    let inside = Some(Fixture::path("Box"));
    let nested = files.create(repo, inside, "A.md".to_string()).await;

    assert_eq!(second.path, "Plan 2.md");
    assert_eq!(second.text, "");
    assert_eq!(folder.unwrap(), "Box");
    assert_eq!(again.unwrap(), "Box 2");
    assert_eq!(nested.unwrap().path, "Box/A.md");
    assert_eq!(fixture.read("Plan.md"), b"kept");
    for bad in ["a/b", "..", "CON", "a:b", ""] {
        let made = files.create(repo, None, bad.to_string()).await;
        assert!(made.is_err(), "{bad:?}");
    }
}

#[tokio::test]
async fn each_idea_is_its_own_file_in_the_inbox() {
    let fixture = Fixture::new();
    let files = &fixture.files;
    let first = files
        .create_idea(Fixture::REPO, "a seed\nto plant".to_string())
        .await
        .unwrap();
    let second = files
        .create_idea(Fixture::REPO, "another".to_string())
        .await
        .unwrap();

    assert!(first.path.starts_with("Inbox/20"), "{}", first.path);
    assert_ne!(first.path, second.path);
    assert_eq!(fixture.read(&first.path), b"a seed\nto plant");
}

#[tokio::test]
async fn an_attachment_goes_in_the_folder_of_the_note() {
    let app = LinksFixture::new(&[]);
    let (fixture, links) = (&app.base, &app.links);
    let repo = Fixture::REPO;
    let note = Fixture::path("Books/Draft/One.md");
    let add = |name: &str, bytes: &[u8]| {
        links.add_attachment(repo, note.clone(), name.to_string(), STANDARD.encode(bytes))
    };

    let first = add("map.png", b"first").await.unwrap();
    let same = add("map.png", b"first").await.unwrap();
    let other = add("map.png", b"other").await.unwrap();
    let odd = add("..\\..\\a [1]|#.png", b"odd").await.unwrap();

    assert_eq!(first.path, "Books/Draft/.attachments/One.md/map.png");
    assert_eq!(first.insert, "![map](.attachments/One.md/map.png)");
    assert_eq!(same, first);
    assert_eq!(other.path, "Books/Draft/.attachments/One.md/map 2.png");
    assert_eq!(other.insert, "![map 2](.attachments/One.md/map%202.png)");
    assert_eq!(fixture.read(&first.path), b"first");
    assert_eq!(fixture.read(&other.path), b"other");
    assert!(
        odd.path.starts_with("Books/Draft/.attachments/One.md/")
            && !odd.path.contains(['[', ']', '|', '#']),
        "{odd:?}"
    );

    let root_note = Fixture::path("Loose.md");
    let loose = links
        .add_attachment(
            repo,
            root_note,
            "map.png".to_string(),
            STANDARD.encode(b"first"),
        )
        .await
        .unwrap();
    assert_eq!(loose.path, ".attachments/Loose.md/map.png");
    assert_eq!(loose.insert, "![map](.attachments/Loose.md/map.png)");
}

#[tokio::test]
async fn add_file_takes_a_free_name_and_keeps_the_old_file() {
    let fixture = Fixture::new();
    let add = |folder: Option<&str>, bytes: &[u8]| {
        fixture.files.add_file(
            Fixture::REPO,
            Outside::file(folder, &[], "plan.html", bytes),
        )
    };

    let first = add(Some("Box"), b"first").await.unwrap();
    let second = add(Some("Box"), b"second").await.unwrap();
    let same = add(Some("Box"), b"first").await.unwrap();
    let top = add(None, b"top").await.unwrap();

    assert_eq!(first, "Box/plan.html");
    assert_eq!(second, "Box/plan 2.html");
    assert_eq!(same, "Box/plan 3.html");
    assert_eq!(top, "plan.html");
    assert_eq!(fixture.read(&first), b"first");
    assert_eq!(fixture.read(&second), b"second");
}

#[tokio::test]
async fn add_folder_cleans_the_name_and_takes_a_free_one() {
    let fixture = Fixture::new();
    let add = |name: &str| {
        fixture
            .files
            .add_folder(Fixture::REPO, None, name.to_string())
    };

    let first = add("Why: plants wilt?").await.unwrap();
    let second = add("Why: plants wilt?").await.unwrap();

    assert_eq!(first, "Why- plants wilt-");
    assert_eq!(second, "Why- plants wilt- 2");
    assert!(add(".hidden").await.is_err());
}

#[tokio::test]
async fn add_file_cleans_names_and_makes_the_folders_within() {
    let fixture = Fixture::new();

    let path = fixture
        .files
        .add_file(
            Fixture::REPO,
            Outside::file(Some("Box"), &["a:b", "deep"], "x|y.png", b"png"),
        )
        .await
        .unwrap();

    assert_eq!(path, "Box/a-b/deep/x-y.png");
    assert_eq!(fixture.read(&path), b"png");
}

#[tokio::test]
async fn add_file_refuses_a_dot_name_and_a_way_out() {
    let fixture = Fixture::new();
    fixture.write("Box/A.md", b"a");
    let cases: [(&[&str], &str); 7] = [
        (&[], ".env"),
        (&[], ".."),
        (&[], "..\\out.txt"),
        (&[], "../out.txt"),
        (&[".."], "out.txt"),
        (&[".git"], "config"),
        (&["deep/../.."], "out.txt"),
    ];
    let hidden = [".attachments", ".attachments/sub", "Box/.old"];

    for (within, name) in cases {
        let added = fixture
            .files
            .add_file(
                Fixture::REPO,
                Outside::file(Some("Box"), within, name, b"bad"),
            )
            .await;
        assert!(added.is_err(), "{within:?} {name}");
    }
    for folder in hidden {
        let request = Outside::file(Some(folder), &[], "page.html", b"bad");
        let added = fixture.files.add_file(Fixture::REPO, request).await;
        assert!(added.is_err(), "{folder}");
        assert!(!fixture.on_disk(folder).exists(), "{folder}");
    }

    assert_eq!(fixture.names(), ["Box/A.md"]);
    assert!(!fixture.dir.path().join("out.txt").exists());
}

#[tokio::test]
async fn rename_moves_and_never_replaces() {
    let fixture = Fixture::new();
    let files = &fixture.files;
    let repo = Fixture::REPO;
    let path = Fixture::path;
    fixture.write("A.md", b"a\r\n");
    fixture.write("B.md", b"b");
    fixture.write("Box/C.md", b"c");

    assert!(
        files
            .rename(repo, path("A.md"), path("B.md"))
            .await
            .is_err()
    );
    assert_eq!(fixture.read("B.md"), b"b");

    files
        .rename(repo, path("A.md"), path("New/Deep/A.md"))
        .await
        .unwrap();
    files
        .rename(repo, path("B.md"), path("b.md"))
        .await
        .unwrap();
    files
        .rename(repo, path("Box"), path("Crate"))
        .await
        .unwrap();

    assert_eq!(fixture.names(), ["Crate/C.md", "New/Deep/A.md", "b.md"]);
    assert_eq!(fixture.read("New/Deep/A.md"), b"a\r\n");
    assert!(
        files
            .rename(repo, path("Crate"), path("Crate/In"))
            .await
            .is_err()
    );
}

#[tokio::test]
async fn duplicate_copies_the_same_bytes_under_a_free_name() {
    let fixture = Fixture::new();
    let files = &fixture.files;
    fixture.write("Box/A.md", b"\xef\xbb\xbfa\r\n");

    let note = files
        .duplicate(Fixture::REPO, Fixture::path("Box/A.md"))
        .await;
    let folder = files.duplicate(Fixture::REPO, Fixture::path("Box")).await;

    assert_eq!(note.unwrap(), "Box/A 2.md");
    assert_eq!(folder.unwrap(), "Box 2");
    assert_eq!(fixture.read("Box 2/A.md"), b"\xef\xbb\xbfa\r\n");
    assert_eq!(fixture.read("Box/A 2.md"), b"\xef\xbb\xbfa\r\n");
}

#[tokio::test(flavor = "multi_thread")]
async fn two_saves_against_one_version_lose_no_text() {
    let fixture = Fixture::new();
    for round in 0..20 {
        fixture.write("Note.md", b"base");
        let opened = fixture
            .files
            .open(Fixture::REPO, Fixture::path("Note.md"))
            .await
            .unwrap();

        let first = fixture.save_from(
            "Note.md",
            opened.version.clone(),
            vec![Fixture::edit(4, 4, " one")],
        );
        let second =
            fixture.save_from("Note.md", opened.version, vec![Fixture::edit(4, 4, " two")]);
        let (first, second) = tokio::join!(first, second);

        let text = fixture.text("Note.md").await;
        match (first.unwrap(), second.unwrap()) {
            (SaveOutcome::Saved { .. }, SaveOutcome::DiskChanged { document }) => {
                assert_eq!(
                    (text.as_str(), document.text.as_str()),
                    ("base one", "base one")
                );
            }
            (SaveOutcome::DiskChanged { document }, SaveOutcome::Saved { .. }) => {
                assert_eq!(
                    (text.as_str(), document.text.as_str()),
                    ("base two", "base two")
                );
            }
            outcomes => panic!("round {round}: {outcomes:?}"),
        }
    }
}

#[tokio::test]
async fn only_a_page_a_picture_or_a_pdf_opens_outside() {
    let fixture = Fixture::new();
    for name in [
        "a.html", "b.PNG", "c.pdf", "run.bat", "go.lnk", "d.md", "plain",
    ] {
        fixture.write(name, b"x");
    }
    fs::create_dir(fixture.root.join("folder.pdf")).unwrap();
    let files = &fixture.files;

    for name in ["a.html", "b.PNG", "c.pdf"] {
        let path = files
            .external_path(Fixture::REPO, Fixture::path(name))
            .await;
        assert_eq!(path.unwrap(), fixture.on_disk(name), "{name}");
    }
    for name in [
        "run.bat",
        "go.lnk",
        "d.md",
        "plain",
        "folder.pdf",
        "gone.pdf",
    ] {
        let path = files
            .external_path(Fixture::REPO, Fixture::path(name))
            .await;
        assert!(path.is_err(), "{name}");
    }
}

#[tokio::test]
async fn a_merge_with_a_conflict_is_one_saved_event() {
    let fixture = Fixture::new();
    fixture.write("Plan.md", b"theirs");
    let mut events = fixture.events.subscribe();
    let request = MergeRequest {
        path: Fixture::path("Plan.md"),
        base_text: "base".to_string(),
        my_text: "mine".to_string(),
        line_end: LineEnd::Lf,
        bom: false,
    };

    let outcome = fixture.files.merge(Fixture::REPO, request).await.unwrap();

    let Ok(AppEvent::RepoChanged(changed)) = events.try_recv() else {
        panic!("no event");
    };
    assert_eq!(changed.source, ChangeSource::Saved);
    assert_eq!(
        changed.paths,
        ["Plan.md".to_string(), outcome.kept_beside.unwrap()]
    );
    assert!(events.try_recv().is_err());
}

#[tokio::test]
async fn merge_brings_back_a_deleted_note_with_its_line_ends_and_mark() {
    let fixture = Fixture::new();
    fixture.write("Win.md", b"\xef\xbb\xbfone\r\ntwo\r\n");
    let opened = fixture
        .files
        .open(Fixture::REPO, Fixture::path("Win.md"))
        .await
        .unwrap();
    fs::remove_file(fixture.on_disk("Win.md")).unwrap();

    let request = MergeRequest {
        path: Fixture::path("Win.md"),
        base_text: opened.text,
        my_text: "one\ntwo\nthree\n".to_string(),
        line_end: opened.line_end,
        bom: opened.bom,
    };
    fixture.files.merge(Fixture::REPO, request).await.unwrap();

    assert_eq!(
        fixture.read("Win.md"),
        b"\xef\xbb\xbfone\r\ntwo\r\nthree\r\n"
    );
}

#[tokio::test]
async fn the_second_copy_of_a_note_with_a_long_name_has_a_name_that_fits() {
    let fixture = Fixture::new();
    let name = format!("{}.md", "n".repeat(240));
    fixture.write(&name, b"theirs\n");

    let request = MergeRequest {
        path: Fixture::path(&name),
        base_text: "base\n".to_string(),
        my_text: "mine\n".to_string(),
        line_end: LineEnd::Lf,
        bom: false,
    };
    let outcome = fixture.files.merge(Fixture::REPO, request).await.unwrap();

    let beside = outcome.kept_beside.expect("the other text is kept");
    assert!(beside.len() <= 255, "{}", beside.len());
    assert_eq!(fixture.read(&beside), b"theirs\n");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_that_a_save_finds_is_still_reported() {
    let fixture = Fixture::new();
    fixture.write("A.md", b"one");
    fixture.files.start().await;
    let opened = fixture
        .files
        .open(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();
    let mut events = fixture.events.subscribe();

    // The save runs before the watcher looks.
    fixture.write("A.md", b"one two");
    let outcome = fixture.save_from("A.md", opened.version, vec![]).await;
    assert!(matches!(outcome, Ok(SaveOutcome::DiskChanged { .. })));

    let event = tokio::time::timeout(Duration::from_secs(5), events.recv()).await;
    let Ok(Ok(AppEvent::RepoChanged(changed))) = event else {
        panic!("no event: {event:?}");
    };
    assert_eq!(changed.source, ChangeSource::Outside);
    assert_eq!(changed.paths, ["A.md"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_of_letter_case_is_not_an_outside_change() {
    let fixture = Fixture::new();
    fixture.write("plan.md", b"one");
    fixture.files.start().await;
    let mut events = fixture.events.subscribe();

    fixture
        .files
        .rename(
            Fixture::REPO,
            Fixture::path("plan.md"),
            Fixture::path("Plan.md"),
        )
        .await
        .unwrap();

    let mut sources = Vec::new();
    while let Ok(Ok(event)) = tokio::time::timeout(Duration::from_millis(1500), events.recv()).await
    {
        if let AppEvent::RepoChanged(changed) = event {
            sources.push(changed.source);
        }
    }
    assert_eq!(sources, [ChangeSource::Action]);
}

#[tokio::test]
#[ignore = "known gap"]
async fn a_deleted_note_with_mixed_line_ends_keeps_the_end_of_each_line() {
    let fixture = Fixture::new();
    fixture.write("Mix.md", b"a\r\nb\nc\nd\n");
    let opened = fixture
        .files
        .open(Fixture::REPO, Fixture::path("Mix.md"))
        .await
        .unwrap();
    fs::remove_file(fixture.on_disk("Mix.md")).unwrap();

    let request = MergeRequest {
        path: Fixture::path("Mix.md"),
        base_text: opened.text,
        my_text: "a\nb\nC\nd\n".to_string(),
        line_end: opened.line_end,
        bom: opened.bom,
    };
    fixture.files.merge(Fixture::REPO, request).await.unwrap();

    assert_eq!(fixture.read("Mix.md"), b"a\r\nb\nC\nd\n");
}
