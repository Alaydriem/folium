use std::time::{Duration, Instant};

use folium_lib::services::links::{NoteParser, Sentence};

#[test]
fn a_long_line_is_cut_between_characters() {
    let line = format!("{0}a[[A]]{0}", "\u{e9}".repeat(200));
    let at = line.find('[').unwrap();

    let sentence = Sentence::around(&line, at..at + 5);

    assert!(line[sentence].contains("[[A]]"));
}

#[test]
fn many_links_on_one_line_are_quick() {
    let line = "`x` [[Some Name]] then [t](a.md) words ".repeat(20_000);
    let start = Instant::now();

    let links = NoteParser::parse(&line);

    assert_eq!(links.len(), 40_000);
    assert!(
        start.elapsed() < Duration::from_secs(8),
        "{:?}",
        start.elapsed()
    );
}
