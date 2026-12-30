use common::request::MergeRequest;
use common::response::SaveOutcome;
use common::structs::LineEnd;

use super::fixture::Fixture;

// The largest text file that opens, as the person is told: 5 MB.
const LIMIT: usize = 5 * 1024 * 1024;

// Lines of 1 KB that all differ, so a text of the limit has few lines to compare.
fn text_of(bytes: usize) -> Vec<u8> {
    (0..)
        .flat_map(|line: u32| format!("{line:x<1023}\n").into_bytes())
        .take(bytes)
        .collect()
}

#[tokio::test]
async fn a_code_file_of_the_limit_opens_and_can_still_be_saved_when_it_grew() {
    let fixture = Fixture::new();
    let mut bytes = text_of(LIMIT);
    fixture.write("code.py", &bytes);

    let opened = fixture
        .files
        .open(Fixture::REPO, Fixture::path("code.py"))
        .await
        .unwrap();
    assert_eq!(opened.text.len(), LIMIT);

    // Another program makes the open file one byte larger.
    bytes.push(b'y');
    fixture.write("code.py", &bytes);

    let refused = fixture
        .files
        .open(Fixture::REPO, Fixture::path("code.py"))
        .await;
    assert_eq!(
        refused.err().map(|error| error.to_string()).as_deref(),
        Some("the file is larger than 5 MB")
    );
    let outcome = fixture
        .save_from(
            "code.py",
            opened.version.clone(),
            vec![Fixture::edit(0, 0, "# ")],
        )
        .await
        .unwrap();
    assert!(matches!(outcome, SaveOutcome::DiskChanged { .. }));

    // The page then merges, so what was typed reaches the disk.
    let request = MergeRequest {
        path: Fixture::path("code.py"),
        base_text: opened.text.clone(),
        my_text: format!("# {}", opened.text),
        line_end: LineEnd::Lf,
        bom: false,
    };
    fixture.files.merge(Fixture::REPO, request).await.unwrap();
    let merged = fixture.read("code.py");
    assert!(merged.starts_with(b"# 0x"));
    assert!(merged.ends_with(b"y"));
}

#[tokio::test]
async fn a_larger_text_file_is_refused_before_its_bytes_are_read() {
    let fixture = Fixture::new();
    let mut bytes = text_of(LIMIT + 1);
    // A read of the bytes would find this and say that the file is not text.
    bytes[0] = 0;
    // The code of a page has the same limit.
    fixture.write("plan.html", &bytes);

    let refused = fixture
        .files
        .open(Fixture::REPO, Fixture::path("plan.html"))
        .await;

    assert_eq!(
        refused.unwrap_err().to_string(),
        "the file is larger than 5 MB"
    );
}

#[tokio::test]
async fn a_note_has_no_limit() {
    let fixture = Fixture::new();
    fixture.write("Garden.md", &text_of(LIMIT + 1));

    assert_eq!(fixture.text("Garden.md").await.len(), LIMIT + 1);
}
