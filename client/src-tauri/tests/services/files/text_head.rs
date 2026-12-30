use folium_lib::services::files::TextHead;

use super::fixture::Fixture;

#[test]
fn gives_the_first_lines_of_a_text_file() {
    let fixture = Fixture::new();
    let lines: Vec<String> = (1..=40).map(|at| format!("row {at}")).collect();
    let text = format!("\u{feff}{}\r\n", lines.join("\r\n"));
    fixture.write("rows.py", text.as_bytes());

    let head = TextHead::of(&fixture.root.join("rows.py"));

    assert_eq!(head, Some(lines[..30].join("\n")));
}

#[test]
fn reads_no_more_than_the_first_4_kilobytes() {
    let fixture = Fixture::new();
    // A letter lies across the end of the part that is read.
    let mut long = vec![b'a'; 4095];
    long.extend_from_slice("é and more".as_bytes());
    fixture.write("long.json", &long);

    let head = TextHead::of(&fixture.root.join("long.json"));

    assert_eq!(head, Some("a".repeat(4095)));
}

#[test]
fn gives_nothing_for_a_file_that_is_not_text() {
    let fixture = Fixture::new();
    fixture.write("beds.json", b"thyme\0sage");
    fixture.write("latin.py", b"caf\xe9 beds");

    for name in ["beds.json", "latin.py", "gone.py"] {
        assert_eq!(TextHead::of(&fixture.root.join(name)), None, "{name}");
    }
}
