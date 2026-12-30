use std::fs;

use common::request::MergeRequest;
use common::structs::{EntryKind, LineEnd, RepoPath};
use folium_lib::services::files::{TextFile, TreeBuilder};

use super::fixture::Fixture;

#[tokio::test]
async fn files_of_code_and_words_are_text_in_the_tree() {
    let fixture = Fixture::new();
    for path in [
        "water.py",
        "beds.json",
        "labels.mjs",
        "index.php",
        "main.rs",
        "seed order.txt",
        "Makefile",
        "notes.xyz",
    ] {
        fixture.write(path, b"thyme and sage\n");
    }
    fixture.write("empty", b"");
    fixture.write("packed.xyz", b"thyme\0sage");
    fixture.write("latin", b"caf\xe9 beds");
    // The letter lies across the end of the part that is read.
    let mut long = vec![b'a'; 4095];
    long.extend_from_slice("é and more".as_bytes());
    fixture.write("long.xyz", &long);
    // Words inside, and endings that are never read.
    for path in ["box.zip", "plan.docx", "song.mp3", "setup.exe"] {
        fixture.write(path, b"thyme");
    }

    let tree = fixture.files.tree(Fixture::REPO).await.unwrap();

    let kinds: Vec<(&str, EntryKind)> = tree
        .iter()
        .map(|entry| (entry.path.as_str(), entry.kind))
        .collect();
    use EntryKind::{Other, Text};
    assert_eq!(
        kinds,
        [
            ("beds.json", Text),
            ("box.zip", Other),
            ("empty", Text),
            ("index.php", Text),
            ("labels.mjs", Text),
            ("latin", Other),
            ("long.xyz", Text),
            ("main.rs", Text),
            ("Makefile", Text),
            ("notes.xyz", Text),
            ("packed.xyz", Other),
            ("plan.docx", Other),
            ("seed order.txt", Text),
            ("setup.exe", Other),
            ("song.mp3", Other),
            ("water.py", Text),
        ]
    );
}

#[test]
fn a_name_answers_without_the_file_only_for_a_known_ending() {
    for name in ["water.PY", "a.bat", "b.cmd", "c.mcfunction", "d.ps1"] {
        assert_eq!(TextFile::by_name(name), Some(true), "{name}");
    }
    for name in [
        "box.zip",
        "song.mp3",
        "plan.docx",
        "a.sqlite",
        "font.woff2",
        "tool.exe",
        "map.lnk",
        "plan.svg",
        "level.nbt",
        "house.mcstructure",
        "level.dat",
        "r.0.0.mca",
        "000003.ldb",
        "barn.schem",
    ] {
        assert_eq!(TextFile::by_name(name), Some(false), "{name}");
    }
    for name in ["Makefile", "txt", "notes.xyz"] {
        assert_eq!(TextFile::by_name(name), None, "{name}");
    }
}

#[test]
fn notes_pages_pictures_and_pdf_keep_their_kinds() {
    for (name, kind) in [
        ("a.md", EntryKind::Note),
        ("a.html", EntryKind::Artifact),
        ("a.svg", EntryKind::Image),
        ("a.pdf", EntryKind::Pdf),
        ("a.txt", EntryKind::Text),
        ("Makefile", EntryKind::Other),
    ] {
        assert_eq!(TreeBuilder::kind(name), kind, "{name}");
    }
}

#[tokio::test]
async fn a_file_with_a_zero_byte_is_not_opened_and_not_written() {
    let fixture = Fixture::new();
    let bytes = b"thyme\0sage";
    fixture.write("beds.json", bytes);
    let path = RepoPath::new("beds.json").unwrap();

    let opened = fixture.files.open(Fixture::REPO, path).await;
    let saved = fixture
        .save_from(
            "beds.json",
            "any".to_string(),
            vec![Fixture::edit(0, 0, "x")],
        )
        .await;

    assert!(opened.unwrap_err().to_string().contains("not text"));
    assert!(saved.unwrap_err().to_string().contains("not text"));
    assert_eq!(fixture.read("beds.json"), bytes);
}

#[tokio::test]
async fn a_merge_does_not_write_over_a_file_with_a_zero_byte() {
    let fixture = Fixture::new();
    let bytes = b"thyme\0sage";
    fixture.write("beds.json", bytes);
    let request = MergeRequest {
        path: RepoPath::new("beds.json").unwrap(),
        my_text: "thyme and mint".to_string(),
        base_text: "thyme".to_string(),
        line_end: LineEnd::Lf,
        bom: false,
    };

    let merged = fixture.files.merge(Fixture::REPO, request).await;

    assert!(merged.unwrap_err().to_string().contains("not text"));
    assert_eq!(fixture.read("beds.json"), bytes);
    assert_eq!(fixture.names(), ["beds.json"]);
}

#[tokio::test]
async fn a_note_that_is_not_text_still_opens_and_is_only_read() {
    let fixture = Fixture::new();
    // UTF-16 with its mark, and UTF-8 with a zero byte.
    fixture.write("wide.md", b"\xff\xfes\0a\0g\0e\0");
    fixture.write("zero.md", b"thyme\0sage");

    for (name, reason) in [
        ("wide.md", "The file is not UTF-8 text"),
        ("zero.md", "The file is not text"),
    ] {
        let path = RepoPath::new(name).unwrap();
        let document = fixture.files.open(Fixture::REPO, path).await.unwrap();
        assert_eq!(document.read_only.as_deref(), Some(reason), "{name}");
    }
}

#[test]
fn the_page_has_the_same_text_endings() {
    let list = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../src/js/app/files/TextEndings.ts"
    );
    let source = fs::read_to_string(list).unwrap();
    let (_, list) = source.split_once("= [").unwrap();
    let (list, _) = list.split_once(']').unwrap();
    let endings: Vec<&str> = list.split('"').skip(1).step_by(2).collect();

    assert_eq!(endings, TextFile::TEXT_ENDINGS);
}
