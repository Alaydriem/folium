use super::links_fixture::LinksFixture;
use folium_lib::services::links::NoteParser;

#[tokio::test]
async fn the_four_link_forms_are_links() {
    let text = "[[B]] [[B|bee]] [[B#Head]] [bee](B.md) [b](sub/My%20Note.md#x) <!-- no -->\n";
    let fixture = LinksFixture::new(&[("A.md", text), ("B.md", ""), ("sub/My Note.md", "")]);

    let links = fixture.outgoing("A.md").await;

    let raws: Vec<&str> = links.iter().map(|link| link.raw.as_str()).collect();
    assert_eq!(
        raws,
        [
            "[[B]]",
            "[[B|bee]]",
            "[[B#Head]]",
            "[bee](B.md)",
            "[b](sub/My%20Note.md#x)"
        ]
    );
    let targets = fixture.targets("A.md").await;
    assert_eq!(targets[..4], vec![Some("B.md".to_string()); 4]);
    assert_eq!(targets[4].as_deref(), Some("sub/My Note.md"));
}

#[tokio::test]
async fn code_and_comments_and_web_addresses_hold_no_link() {
    let text = "`[[B]]` and ``a ` [[B]]``\n\n```\n[[B]]\n```\n\n    [[B]]\n\n<!-- [[B]] -->\n\n<!--\n[[B]]\n-->\n\ntext <!-- [b](B.md) --> \\[[B]] [web](https://x.org/B.md) [mail](mailto:a@b.c) [top](#x) [[#Head]]\n\n- item\n\n  ~~~\n  [[B]]\n  ~~~\n";
    let fixture = LinksFixture::new(&[("A.md", text), ("B.md", "")]);

    assert_eq!(fixture.outgoing("A.md").await, []);
}

#[tokio::test]
async fn a_link_in_a_table_with_an_escaped_pipe_is_one_link() {
    let text = "| a | b |\n|---|---|\n| [[B\\|bee]] | c |\n";
    let fixture = LinksFixture::new(&[("A.md", text), ("B.md", "")]);

    let links = fixture.outgoing("A.md").await;

    assert_eq!(links.len(), 1);
    assert_eq!(links[0].raw, "[[B\\|bee]]");
    assert_eq!(links[0].to_path.as_deref(), Some("B.md"));
}

#[tokio::test]
async fn offsets_are_utf16_in_the_text_with_lf() {
    let fixture = LinksFixture::new(&[
        ("A.md", "\u{feff}Océane 😀\r\nOne. Meet [[B]] here. Two.\r"),
        ("B.md", ""),
    ]);

    let link = fixture.outgoing("A.md").await.remove(0);

    // "Océane " is 7 units, the face 2, the line end 1, "One. Meet " 10.
    assert_eq!((link.start, link.end), (20, 25));
    assert_eq!(link.sentence, "Meet [[B]] here.");
}

#[test]
fn links_in_html_code_are_no_links() {
    let text = "<code>[[A]]</code> [[B]] <CODE class=\"x\">[t](c.md)</CODE>\n\n<pre>\n[[C]]\n</pre>\n\n<codex>[[D]]\n";

    let targets: Vec<String> = NoteParser::parse(text)
        .into_iter()
        .map(|link| link.target)
        .collect();

    assert_eq!(targets, ["B", "D"]);
}

#[test]
fn a_markdown_address_is_read_with_its_escapes_and_entities() {
    let text = "[a](Old\\_x.md) [b](R&amp;D.md) [c](R&#38;D.md#Part)";

    let targets: Vec<String> = NoteParser::parse(text)
        .into_iter()
        .map(|link| link.target)
        .collect();

    assert_eq!(targets, ["Old_x.md", "R&D.md", "R&D.md"]);
}

#[tokio::test]
async fn a_folium_link_is_no_line_in_the_graph_and_no_broken_link() {
    let text = "[Bed](folium://notebook/Garden/f/Beds/Tomatoes.md) [b](<folium://notebook/My Garden/f/Bed.md>)\n\nfolium://notebook/Garden/f/Bed.md <FOLIUM://notebook/Garden/f/Bed.md>\n";
    let fixture = LinksFixture::new(&[("A.md", text), ("Beds/Tomatoes.md", "")]);

    assert_eq!(fixture.outgoing("A.md").await, []);
}
