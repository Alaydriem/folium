use folium_lib::services::links::RepoIndex;
use folium_lib::services::search::{RepoSearch, SearchWords, TextFold};

use super::requests::Requests;
use crate::services::files::fixture::Fixture;

struct Searched {
    fixture: Fixture,
    index: RepoIndex,
}

impl Searched {
    fn new(notes: &[(String, String)]) -> Self {
        let fixture = Fixture::new();
        for (path, text) in notes {
            fixture.write(path, text.as_bytes());
        }
        let index = RepoIndex::build(&fixture.root).unwrap();
        Self { fixture, index }
    }

    // The path and the number of matches of each hit, by path. A blank query asks for the newest
    // files, which is not looked at here.
    fn hits(&self, query: &str) -> Vec<(String, u32)> {
        if SearchWords::new(query).is_empty() {
            return Vec::new();
        }
        let request = Requests::of(query);
        let mut search = RepoSearch::new(&self.index, Fixture::REPO, &request);
        let hits = search.hits().into_iter();
        let mut found: Vec<_> = hits
            .map(|ranked| (ranked.hit.path, ranked.hit.matches))
            .collect();
        found.sort();
        found
    }

    fn take_in_text(&self) {
        while self.index.index_text() {}
        assert_eq!(self.index.text_waiting(), 0);
    }
}

#[test]
fn a_search_finds_the_same_before_and_after_the_text_is_indexed() {
    let letters: Vec<char> = "aAbé\u{301}É\"' \n(*[\0\u{1}\u{fffe}ßİ😀中"
        .chars()
        .collect();
    let mut state = 7_u64;
    let mut pick = |most: usize| {
        state = state
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (state >> 33) as usize % most
    };
    let mut row = |most: usize| -> String {
        let length = pick(most + 1);
        (0..length).map(|_| letters[pick(letters.len())]).collect()
    };
    let notes: Vec<(String, String)> = (0..60)
        .map(|number| (format!("n{number:02}.md"), row(40)))
        .collect();
    let queries: Vec<String> = (0..400).map(|_| row(5)).collect();
    let searched = Searched::new(&notes);

    // Every note read from one end to the other, which is slow and surely right.
    let expected = |query: &str| -> Vec<(String, u32)> {
        let mut words = SearchWords::new(query).words().to_vec();
        words.sort();
        words.dedup();
        if words.is_empty() {
            return Vec::new();
        }
        notes
            .iter()
            .filter_map(|(path, text)| {
                let text = TextFold::fold(text);
                let title = path.trim_end_matches(".md");
                let found = words
                    .iter()
                    .all(|word| title.contains(word.as_str()) || text.contains(word.as_str()));
                let matches = words
                    .iter()
                    .map(|word| text.matches(word.as_str()).count() as u32)
                    .sum();
                found.then(|| (path.clone(), matches))
            })
            .collect()
    };

    for query in &queries {
        assert_eq!(searched.hits(query), expected(query), "{query:?} before");
    }
    searched.take_in_text();
    for query in &queries {
        assert_eq!(searched.hits(query), expected(query), "{query:?} after");
    }
}

#[test]
fn a_search_reads_only_the_notes_that_can_hold_the_words() {
    let notes: Vec<(String, String)> = (0..50)
        .map(|number| {
            (
                format!("n{number}.md"),
                format!("Row {number}: oak and ash"),
            )
        })
        .chain([("one.md".to_string(), "A quince is here.".to_string())])
        .collect();
    let searched = Searched::new(&notes);
    searched.take_in_text();
    let before = searched.index.notes_read();

    assert_eq!(searched.hits("walnut"), []);
    assert_eq!(searched.hits("zz"), []);
    assert_eq!(searched.index.notes_read(), before);

    assert_eq!(searched.hits("quince"), [("one.md".to_string(), 1)]);
    assert_eq!(searched.hits("qu"), [("one.md".to_string(), 1)]);
    assert_eq!(searched.index.notes_read(), before + 2);
}

#[test]
fn a_changed_note_is_searched_with_its_new_text() {
    let large = |word: &str| format!("{word}\n{}", "A line of a long book.\n".repeat(60_000));
    let mut searched = Searched::new(&[
        ("Big.md".to_string(), large("quince")),
        ("Grown.md".to_string(), "quince".to_string()),
        ("Small.md".to_string(), "quince".to_string()),
    ]);
    searched.take_in_text();
    assert_eq!(searched.hits("quince").len(), 3);

    searched.fixture.write("Big.md", large("walnut").as_bytes());
    searched
        .fixture
        .write("Grown.md", large("walnut").as_bytes());
    searched.fixture.write("Small.md", b"walnut");
    let paths = ["Big.md", "Grown.md", "Small.md"].map(str::to_string);
    let later = searched.index.apply_small(&paths).unwrap();

    // Before the large notes are taken in, and after each step that follows.
    assert_eq!(later, ["Big.md", "Grown.md"]);
    assert_eq!(searched.hits("walnut").len(), 3);
    assert_eq!(searched.hits("quince"), []);
    searched.index.apply(&paths).unwrap();
    searched.take_in_text();
    assert_eq!(searched.hits("walnut").len(), 3);
    assert_eq!(searched.hits("quince"), []);
}
