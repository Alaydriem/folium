use std::fs::{self, File};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use common::structs::SearchKind;
use common::structs::{AppEvent, ChangeSource, RepoChanged};
use folium_lib::services::links::{IndexKeeper, RepoIndex};
use folium_lib::services::search::backend::SearchBackendType;
use folium_lib::services::search::{PageText, RepoSearch};

use super::requests::Requests;
use crate::services::files::fixture::Fixture;

#[test]
fn words_are_on_one_line_for_each_block() {
    assert_eq!(
        PageText::of("<h1>Bed map</h1><p>Low&nbsp;herbs &amp; thyme"),
        "Bed map\nLow herbs & thyme"
    );
    assert_eq!(
        PageText::of("<ul>\n  <li>Saw\n\t the   wood</li><li>Glue it<br>Wait</li></ul>"),
        "Saw the wood\nGlue it\nWait"
    );
    assert_eq!(
        PageText::of("<table><tr><td>Oak</td><th>Ash</th></tr></table>th<b>ym</b>e"),
        "Oak Ash\nthyme"
    );
}

#[test]
fn the_title_comes_first_and_the_rest_of_the_head_is_left_out() {
    let page = "<!DOCTYPE html><html><head><meta name=\"a\" content=\"meta\">stray\
                <title>Herb &amp; bed plan</title></head><body>Sow</body></html>";
    assert_eq!(PageText::of(page), "Herb & bed plan\nSow");
    // A head that is never closed ends where the text of the page starts.
    assert_eq!(
        PageText::of("<head><title>Shed</title><p>Nails"),
        "Shed\nNails"
    );
    assert_eq!(PageText::of("\u{feff}<p>Sow"), "Sow");
}

#[test]
fn code_pictures_comments_and_attributes_are_left_out() {
    let picture = "iVBORw0KGgo".repeat(1000);
    let page = format!(
        "a<script>if (x < 1) {{ \"</p>\" }}</SCRIPT >b<style>p {{}}</style>c\
         <template><p>no</p><template>no</template>no</template>d\
         <svg><title>no</title></svg>e<svg/>f<noscript>no</noscript>g\
         <!-- no > no -->h<!-->i<?xml no?>j\
         <img src=\"data:image/png;base64,{picture}\" alt=\"no\">k\
         <a title='no > no' data-x = \"<p>no\">l</a>"
    );
    assert_eq!(PageText::of(&page), "abcdefghijkl");
}

#[test]
fn text_that_is_cut_off_ends_cleanly() {
    for (page, text) in [
        ("Sow<p class=\"a", "Sow"),
        ("Sow<p", "Sow"),
        ("Sow</p", "Sow"),
        ("Sow<!-- no", "Sow"),
        ("Sow<script>no", "Sow"),
        ("Sow<style>no</styl", "Sow"),
        ("Sow<svg><p>no", "Sow"),
        ("<title>Shed<p>no", "Shed"),
        ("Sow <", "Sow <"),
        ("1 < 2 <3 é<é 中</中>", "1 < 2 <3 é<é 中"),
        ("中<b>é</b>😀", "中é😀"),
        ("", ""),
    ] {
        assert_eq!(PageText::of(page), text, "{page:?}");
    }
}

#[test]
fn only_the_named_signs_and_numbers_are_read() {
    assert_eq!(
        PageText::of("&lt;&gt;&quot;&apos;&#65;&#x42;&#X43;&#160;x"),
        "<>\"'ABC x"
    );
    assert_eq!(
        PageText::of("&bogus; & &amp &#; &#xZ; &#0; &#1114112; &é;"),
        "&bogus; & &amp &#; &#xZ; &#0; &#1114112; &é;"
    );
}

#[test]
fn the_common_signs_of_punctuation_and_of_accented_letters_are_read() {
    assert_eq!(
        PageText::of(
            "&mdash;&ndash;&hellip;&middot;&bull;&times;&deg;&laquo;&raquo;&lsquo;&rsquo;\
             &ldquo;&rdquo;&copy;&reg;&trade;&euro;&pound;&sect;&para;&rarr;&larr;"
        ),
        "\u{2014}\u{2013}\u{2026}\u{b7}\u{2022}\u{d7}\u{b0}\u{ab}\u{bb}\u{2018}\u{2019}\
         \u{201c}\u{201d}\u{a9}\u{ae}\u{2122}\u{20ac}\u{a3}\u{a7}\u{b6}\u{2192}\u{2190}"
    );
    assert_eq!(
        PageText::of("Oc&eacute;ane &Eacute;t&eacute; &AElig;&aelig;&szlig;&Uuml;&yuml;&THORN;"),
        "Océane Été ÆæßÜÿÞ"
    );
}

#[test]
fn an_empty_style_or_script_in_a_drawing_leaves_the_rest_of_the_page() {
    assert_eq!(
        PageText::of("Sow<svg><style/><script src=\"a\" /></svg><p>Water"),
        "Sow\nWater"
    );
}

#[test]
fn the_labels_of_a_drawing_are_read_each_on_its_own_line() {
    let page = "Map<svg><title>no</title><desc>no</desc><defs><text>no</text></defs>\
                <style>no</style><script>no</script><rect/>no<g><text x=\"1\">Bean <tspan>row</tspan>\
                <title>no</title></text> <text>Shed</text><text/>no</g></svg>end\
                <template><svg><text>no</text></svg></template>";
    assert_eq!(PageText::of(page), "Map\nBean row\nShed\nend");
}

#[test]
fn a_page_in_utf_16_is_read_by_its_byte_order_mark() {
    let text = "\u{feff}<p>Sow the Océane bean 😀";
    let little: Vec<u8> = text.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let big: Vec<u8> = text.encode_utf16().flat_map(u16::to_be_bytes).collect();
    for bytes in [little, big] {
        assert_eq!(PageText::of_bytes(&bytes), "Sow the Océane bean 😀");
    }
}

// A repo with files that did not change for an hour.
struct Pages {
    fixture: Fixture,
}

impl Pages {
    fn new(files: &[(&str, &str)]) -> Self {
        let pages = Self {
            fixture: Fixture::new(),
        };
        for (path, text) in files {
            pages.old(path, text);
        }
        pages
    }

    fn old(&self, path: &str, text: &str) {
        self.fixture.write(path, text.as_bytes());
        self.age(path);
    }

    fn age(&self, path: &str) {
        self.set_time(path, SystemTime::now() - Duration::from_secs(3600));
    }

    fn set_time(&self, path: &str, time: SystemTime) {
        let file = File::options()
            .write(true)
            .open(self.fixture.on_disk(path))
            .unwrap();
        file.set_modified(time).unwrap();
    }

    fn open(&self) -> RepoIndex {
        let file = self.fixture.dir.path().join("index").join("test.sqlite");
        RepoIndex::open(&self.fixture.root, &file).unwrap()
    }

    fn filled(index: &RepoIndex) {
        while index.index_text() {}
        assert_eq!(index.text_waiting(), 0);
    }

    fn can_hold(index: &RepoIndex, word: &str, path: &str) -> bool {
        index.candidates(word).iter().any(|found| found == path)
    }

    // The path and the excerpt of each page that a search for the word gives, by path.
    fn search(index: &RepoIndex, word: &str) -> Vec<(String, String)> {
        let mut request = Requests::of(word);
        request.kinds = vec![SearchKind::Artifact];
        let mut search = RepoSearch::new(index, Fixture::REPO, &request);
        let hits = search.hits().into_iter();
        let mut found: Vec<_> = hits
            .map(|ranked| (ranked.hit.path, ranked.hit.excerpt))
            .collect();
        found.sort();
        found
    }

    fn found(path: &str, excerpt: &str) -> Vec<(String, String)> {
        vec![(path.to_string(), excerpt.to_string())]
    }
}

#[test]
fn a_page_that_grew_too_large_while_closed_loses_its_old_text() {
    let pages = Pages::new(&[("Bed.html", "<p>quince")]);
    Pages::filled(&pages.open());
    let long = "long book ".repeat(120_000);
    pages.old("Bed.html", &format!("<p>walnut. {long}"));

    let index = pages.open();
    Pages::filled(&index);

    assert_eq!(
        Pages::search(&index, "walnut"),
        Pages::found("Bed.html", "walnut.")
    );
    assert!(Pages::search(&index, "quince").is_empty());
}

#[test]
fn a_page_is_found_by_its_text_before_and_after_it_is_taken_in() {
    let pages = Pages::new(&[
        ("Bed.html", "<p>quince<script>walnut</script>"),
        ("Old.HTM", "<p>quince"),
        ("Note.md", "plain"),
    ]);
    let index = pages.open();

    assert!(Pages::can_hold(&index, "quince", "Bed.html"));
    let both = [("Bed.html", "quince"), ("Old.HTM", "quince")]
        .map(|(path, excerpt)| (path.to_string(), excerpt.to_string()));
    assert_eq!(Pages::search(&index, "quince"), both);
    Pages::filled(&index);
    let read = index.notes_read();

    assert!(Pages::can_hold(&index, "quince", "Bed.html"));
    assert!(Pages::can_hold(&index, "quince", "Old.HTM"));
    assert!(!Pages::can_hold(&index, "walnut", "Bed.html"));
    assert_eq!(Pages::search(&index, "quince"), both);
    assert_eq!(index.notes_read(), read);
}

#[test]
fn a_changed_page_is_found_by_its_new_words_and_a_renamed_or_deleted_one_is_gone() {
    let pages = Pages::new(&[("Bed.html", "<p>quince"), ("in/Shed.html", "<p>nails")]);
    let mut index = pages.open();
    Pages::filled(&index);

    pages.fixture.write("Bed.html", b"<p>walnut");
    index.apply(&["Bed.html".to_string()]).unwrap();

    let walnut = Pages::found("Bed.html", "walnut");
    assert_eq!(Pages::search(&index, "walnut"), walnut);
    Pages::filled(&index);
    assert!(Pages::can_hold(&index, "walnut", "Bed.html"));
    assert!(!Pages::can_hold(&index, "quince", "Bed.html"));
    assert_eq!(Pages::search(&index, "walnut"), walnut);

    fs::rename(pages.fixture.on_disk("in"), pages.fixture.on_disk("out")).unwrap();
    fs::remove_file(pages.fixture.on_disk("Bed.html")).unwrap();
    index
        .apply(&["in", "out", "Bed.html"].map(str::to_string))
        .unwrap();
    Pages::filled(&index);

    assert!(index.candidates("walnut").is_empty());
    assert_eq!(index.candidates("nails"), ["out/Shed.html"]);
    assert_eq!(
        Pages::search(&index, "nails"),
        Pages::found("out/Shed.html", "nails")
    );
}

#[test]
fn a_refresh_sees_the_pages_that_changed_without_a_word() {
    let pages = Pages::new(&[("Bed.html", "<p>quince"), ("Shed.html", "<p>nails")]);
    let mut index = pages.open();
    Pages::filled(&index);

    pages.fixture.write("Bed.html", b"<p>walnut bed");
    pages.fixture.write("New.html", b"<p>walnut new");
    fs::remove_file(pages.fixture.on_disk("Shed.html")).unwrap();
    index.refresh().unwrap();

    assert_eq!(index.text_waiting(), 2);
    assert_eq!(
        Pages::search(&index, "\"walnut bed\""),
        Pages::found("Bed.html", "walnut bed")
    );
    Pages::filled(&index);
    assert!(Pages::can_hold(&index, "walnut", "New.html"));
    assert!(!Pages::can_hold(&index, "quince", "Bed.html"));
    assert!(index.candidates("nails").is_empty());
}

#[test]
fn what_changed_while_closed_is_found() {
    let pages = Pages::new(&[("Bed.html", "<p>quince"), ("Shed.html", "<p>nails")]);
    Pages::filled(&pages.open());
    pages.old("Bed.html", "<p>walnut bed");
    fs::remove_file(pages.fixture.on_disk("Shed.html")).unwrap();

    let index = pages.open();

    assert_eq!(index.text_waiting(), 1);
    Pages::filled(&index);
    assert!(Pages::can_hold(&index, "walnut", "Bed.html"));
    assert!(index.candidates("nails").is_empty());
}

#[test]
fn an_edit_of_the_same_size_and_time_just_after_a_change_is_found() {
    let pages = Pages::new(&[]);
    let just_now = SystemTime::now();
    pages.fixture.write("Bed.html", b"<p>quince");
    pages.set_time("Bed.html", just_now);
    Pages::filled(&pages.open());
    pages.fixture.write("Bed.html", b"<p>walnut");
    pages.set_time("Bed.html", just_now);

    let index = pages.open();

    assert_eq!(
        Pages::search(&index, "walnut"),
        Pages::found("Bed.html", "walnut")
    );
    Pages::filled(&index);
    assert!(Pages::can_hold(&index, "walnut", "Bed.html"));
    assert!(!Pages::can_hold(&index, "quince", "Bed.html"));
}

#[test]
fn the_size_of_the_text_and_not_of_the_file_counts() {
    let picture = "A".repeat(1_500_000);
    let long = "long book ".repeat(120_000);
    let pages = Pages::new(&[
        ("Picture.html", &format!("<img src=\"{picture}\"><p>quince")),
        ("Long.html", &format!("<p>walnut {long}")),
        ("Huge.html", "<p>nails"),
    ]);
    // Longer than a page whose text is read, without the time to write it.
    File::options()
        .write(true)
        .open(pages.fixture.on_disk("Huge.html"))
        .unwrap()
        .set_len(PageText::LARGEST + 1)
        .unwrap();
    pages.age("Huge.html");
    let index = pages.open();
    Pages::filled(&index);
    let read = index.notes_read();

    assert_eq!(read, 2);
    assert_eq!(
        Pages::search(&index, "quince"),
        Pages::found("Picture.html", "quince")
    );
    assert!(Pages::search(&index, "nails").is_empty());
    assert!(!Pages::can_hold(&index, "nails", "Huge.html"));
    // Both searches read the page whose text the backend does not have, and no other.
    assert_eq!(index.notes_read(), read + 2);
    // Too much text for the backend: it is read for each search.
    assert!(Pages::can_hold(&index, "walnut", "Long.html"));
    let long = Pages::search(&index, "walnut");
    assert_eq!(long[0].0, "Long.html");
    assert!(long[0].1.starts_with("walnut long book"));
    assert_eq!(index.notes_read(), read + 3);
}

#[test]
fn without_a_database_the_text_of_a_page_is_read_from_its_file() {
    let pages = Pages::new(&[("Bed.html", "<p>quince")]);
    let links = pages.fixture.dir.path().join("index").join("test.sqlite");
    fs::create_dir_all(SearchBackendType::file_beside(&links).join("in the way")).unwrap();
    let index = pages.open();
    Pages::filled(&index);
    let read = index.notes_read();

    assert!(Pages::can_hold(&index, "quince", "Bed.html"));
    assert_eq!(
        Pages::search(&index, "quince"),
        Pages::found("Bed.html", "quince")
    );
    assert_eq!(index.notes_read(), read + 1);
}

#[test]
fn the_search_of_notes_leaves_pages_out() {
    let pages = Pages::new(&[("Bed.html", "<p>quince"), ("Note.md", "quince")]);
    let index = pages.open();

    for _ in 0..2 {
        let mut request = Requests::of("quince");
        request.kinds = vec![SearchKind::Note];
        let mut search = RepoSearch::new(&index, Fixture::REPO, &request);
        let hits = search.hits().into_iter();
        let found: Vec<String> = hits.map(|ranked| ranked.hit.path).collect();
        assert_eq!(found, ["Note.md"]);
        Pages::filled(&index);
    }
}

// The keeper as a start of the app makes it.
struct Kept;

impl Kept {
    fn start(fixture: &Fixture) -> Arc<IndexKeeper> {
        IndexKeeper::new_shared(fixture.repos.clone(), &fixture.events)
    }

    // Waits for the background, and gives how often a file was read.
    async fn filled(keeper: &IndexKeeper) -> u64 {
        for _ in 0..250 {
            let index = keeper.index(Fixture::REPO).await.unwrap();
            if index.text_waiting() == 0 {
                return index.notes_read();
            }
            drop(index);
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("the text was not sent to the search");
    }
}

#[tokio::test]
async fn a_second_start_reads_no_unchanged_page_and_a_change_is_taken_in_behind() {
    let pages = Pages::new(&[("Bed.html", "<p>quince"), ("Shed.html", "<p>nails")]);
    let keeper = Kept::start(&pages.fixture);
    assert_eq!(Kept::filled(&keeper).await, 2);
    drop(keeper);

    let keeper = Kept::start(&pages.fixture);
    assert_eq!(Kept::filled(&keeper).await, 0);

    pages.old("Bed.html", "<p>walnut bed");
    pages
        .fixture
        .events
        .publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: Fixture::REPO.to_string(),
            paths: vec!["Bed.html".into()],
            source: ChangeSource::Outside,
        }));

    assert_eq!(Kept::filled(&keeper).await, 1);
    let found = keeper
        .ask(Fixture::REPO, None, |index| index.candidates("walnut"))
        .await
        .unwrap();
    assert_eq!(found, ["Bed.html"]);
}
