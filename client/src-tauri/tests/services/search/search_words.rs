use folium_lib::services::search::SearchWords;

fn words(query: &str) -> Vec<String> {
    SearchWords::new(query).words().to_vec()
}

#[test]
fn a_query_is_split_at_spaces() {
    assert_eq!(words("beds thyme"), ["beds", "thyme"]);
    assert_eq!(words("  beds \t thyme "), ["beds", "thyme"]);
}

#[test]
fn words_in_quotes_stay_together() {
    assert_eq!(words("\"low herbs\" bed"), ["low herbs", "bed"]);
    assert_eq!(words("bed\"low herbs\""), ["bed", "low herbs"]);
    assert_eq!(words("\"\" \"  \" bed"), ["bed"]);
}

#[test]
fn case_and_accents_do_not_count() {
    assert_eq!(words("Océane"), ["oceane"]);
}

#[test]
fn a_quote_with_no_partner_is_an_ordinary_letter() {
    assert_eq!(words("say \"hi"), ["say", "\"hi"]);
    assert_eq!(words("\"a b\" 5\""), ["a b", "5\""]);
}

#[test]
fn spaces_alone_give_no_word() {
    assert!(SearchWords::new("   ").is_empty());
    assert!(!SearchWords::new("bed").is_empty());
}
