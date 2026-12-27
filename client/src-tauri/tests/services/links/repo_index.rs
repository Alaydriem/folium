use common::structs::{AppEvent, ChangeSource, RepoChanged};
use folium_lib::services::links::RepoIndex;

use super::links_fixture::LinksFixture;
use crate::services::files::fixture::Fixture;

struct Large;

impl Large {
    // A note of about 10 MB with a link at its start.
    fn note(word: &str) -> String {
        let lines = "A line of a long book. \n".repeat(440_000);
        format!("[[Small]] {word}\n{lines}")
    }
}

#[tokio::test]
async fn a_large_note_is_indexed_beside_small_ones() {
    let fixture = LinksFixture::new(&[("Big.md", &Large::note("first")), ("Small.md", "[[Big]]")]);
    assert_eq!(fixture.of("Small.md").await.incoming.len(), 1);

    fixture
        .base
        .write("Big.md", Large::note("[[Other]]").as_bytes());
    fixture.base.write("Other.md", b"");
    fixture
        .base
        .events
        .publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: Fixture::REPO.to_string(),
            paths: vec!["Big.md".into(), "Other.md".into()],
            source: ChangeSource::Outside,
        }));

    // A question about the large note waits for its new text.
    let big = fixture.targets("Big.md").await;
    assert_eq!(
        big,
        [Some("Small.md".to_string()), Some("Other.md".to_string())]
    );
    assert_eq!(fixture.of("Other.md").await.incoming.len(), 1);
}

#[test]
fn a_changed_large_note_is_left_to_be_read_outside_the_index() {
    let fixture = Fixture::new();
    fixture.write("Big.md", Large::note("first").as_bytes());
    fixture.write("Small.md", b"one");
    let mut index = RepoIndex::build(&fixture.root).unwrap();
    fixture.write("Big.md", Large::note("[[Small|second]]").as_bytes());
    fixture.write("Small.md", b"[[Big]]");

    let later = index
        .apply_small(&["Big.md".to_string(), "Small.md".to_string()])
        .unwrap();

    // The small note is new at once, the large one is still as it was.
    assert_eq!(later, ["Big.md"]);
    assert_eq!(index.links("Small.md").outgoing.len(), 1);
    assert_eq!(index.links("Big.md").outgoing.len(), 1);

    let read = RepoIndex::read_note(&fixture.root, "Big.md").unwrap();
    index.put("Big.md".to_string(), Ok(read));
    assert_eq!(index.links("Big.md").outgoing.len(), 2);
}
