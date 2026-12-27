use folium_lib::services::artifacts::PageTitle;

#[test]
fn takes_the_title_of_the_page_and_not_of_a_drawing() {
    assert_eq!(
        PageTitle::of(b"<TITLE lang=en>\n  Two\n  words </TITLE>").as_deref(),
        Some("Two words")
    );
    assert_eq!(PageTitle::of(b"<body><svg><title>tip</title></svg>"), None);
    assert_eq!(PageTitle::of(b"<title></title>"), None);
    assert_eq!(
        PageTitle::of(b"<title>&#x41;&#66; &unknown; &</title>").as_deref(),
        Some("AB &unknown; &")
    );
}
