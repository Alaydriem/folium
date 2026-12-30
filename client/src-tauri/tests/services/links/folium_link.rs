use folium_lib::services::links::FoliumLink;

struct Expected;

impl Expected {
    fn link(notebook: &str, path: &str) -> Option<FoliumLink> {
        Some(FoliumLink {
            notebook: notebook.to_string(),
            path: path.to_string(),
        })
    }
}

#[test]
fn a_link_names_a_notebook_and_a_path() {
    let found = FoliumLink::parse("folium://notebook/Garden/f/Beds/Tomatoes.md");
    assert_eq!(found, Expected::link("Garden", "Beds/Tomatoes.md"));
    let artifact = FoliumLink::parse("folium://notebook/Garden/a/Plans/Pond%20map.html");
    assert_eq!(artifact, Expected::link("Garden", "Plans/Pond map.html"));
}

#[test]
fn a_coded_space_and_a_plain_space_are_the_same() {
    let plain = FoliumLink::parse("folium://notebook/My Garden/f/Pond map.md");
    let coded = FoliumLink::parse("folium://notebook/My%20Garden/f/Pond%20map.md");
    assert_eq!(plain, Expected::link("My Garden", "Pond map.md"));
    assert_eq!(coded, plain);
}

#[test]
fn the_scheme_may_be_in_capitals() {
    let found = FoliumLink::parse("FOLIUM://notebook/Garden/f/Tomatoes.md");
    assert_eq!(found, Expected::link("Garden", "Tomatoes.md"));
}

#[test]
fn coded_letters_and_marks_are_decoded_one_time() {
    let found = FoliumLink::parse("folium://notebook/Caf%C3%A9/f/Bed%20%231%20100%2541.md");
    assert_eq!(found, Expected::link("Caf\u{e9}", "Bed #1 100%41.md"));
}

#[test]
fn a_coded_slash_stays_in_the_name_of_the_notebook() {
    let found = FoliumLink::parse("folium://notebook/Garden%2FShed/f/Tools.md");
    assert_eq!(found, Expected::link("Garden/Shed", "Tools.md"));
}

#[test]
fn text_after_a_plain_question_mark_or_hash_is_left_out() {
    for text in [
        "folium://notebook/Garden/f/Tomatoes.md?from=calendar",
        "folium://notebook/Garden/f/Tomatoes.md#water",
    ] {
        assert_eq!(
            FoliumLink::parse(text),
            Expected::link("Garden", "Tomatoes.md")
        );
    }
}

#[test]
fn another_shape_is_no_link() {
    for text in [
        "https://notebook/Garden/f/Tomatoes.md",
        "folium:notebook/Garden/f/Tomatoes.md",
        "folium://settings/Garden/f/Tomatoes.md",
        "folium://notebook/Garden/x/Tomatoes.md",
        "folium://notebook//f/Tomatoes.md",
        "folium://notebook/Garden/f/",
        "folium://notebook/Garden/f",
        "folium://notebook/Garden",
        "folium://notebook/Garden/f/Tomatoes%FF.md",
        "folium://notebook/Gard%C3/f/Tomatoes.md",
        "Tomatoes",
        "",
    ] {
        assert_eq!(FoliumLink::parse(text), None, "{text}");
    }
}

// The page writes these; both sides must agree on what is coded.
#[test]
fn a_link_that_the_page_copies_reads_back_exactly() {
    let marks =
        FoliumLink::parse("folium://notebook/Garden/f/a%23b%25c%3Fd%28e%29f%27g%21h%2Ai.md");
    assert_eq!(marks, Expected::link("Garden", "a#b%c?d(e)f'g!h*i.md"));
    let named = FoliumLink::parse(
        "folium://notebook/My%20garden%20%232%20%28%C3%A9t%C3%A9%29%3F/f/50%25%20shade/Bed.md",
    );
    assert_eq!(
        named,
        Expected::link("My garden #2 (\u{e9}t\u{e9})?", "50% shade/Bed.md")
    );
}
