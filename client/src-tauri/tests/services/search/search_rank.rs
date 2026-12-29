use common::structs::{SearchField, SearchGroup};
use folium_lib::services::search::{SearchRank, SearchWords};

const ALL: [SearchField; 3] = [SearchField::Title, SearchField::Folder, SearchField::Text];

fn rank(query: &str, title: &str, folder: &str) -> SearchRank {
    SearchRank::of(&SearchWords::new(query), title, folder, &ALL)
}

#[test]
fn a_title_that_is_the_query_comes_before_one_that_starts_with_it_or_holds_it() {
    let exact = rank("thyme", "Thyme", "");
    let start = rank("thyme", "Thyme from seed", "");
    let inside = rank("thyme", "Wild thyme", "");

    assert!(exact < start);
    assert!(start < inside);
}

#[test]
fn every_word_in_the_title_comes_before_words_shared_with_the_folder_and_the_text() {
    let title = rank("thyme wild", "Wild thyme", "");
    let folder = rank("thyme wild", "Thyme", "Wild");
    let text = rank("thyme wild", "Thyme", "");
    let folder_only = rank("thyme wild", "Tomato", "Wild/Thyme");

    assert!(title < folder);
    assert!(folder < text);
    assert!(text < folder_only);
}

#[test]
fn words_in_the_title_and_the_folder_are_a_hit_by_name() {
    let found = rank("beds thyme", "Thyme", "Plants/Beds");

    assert_eq!(found.group(), SearchGroup::Name);
    assert!(found.left().is_empty());
}

#[test]
fn a_title_of_typed_words_only_comes_before_one_with_more_words() {
    let only = rank("beds thyme", "Thyme", "Plants/Beds");
    let more = rank("beds thyme", "Thyme from seed", "Plants/Beds");
    let phrase = rank("beds \"wild thyme\"", "Wild thyme", "Plants/Beds");
    let longer = rank("beds \"wild thyme\"", "Wild thyme tea", "Plants/Beds");

    assert!(only < more);
    assert!(phrase < longer);
    assert_eq!(only.group(), SearchGroup::Name);
}

#[test]
fn words_that_are_all_in_the_folder_are_a_hit_by_folder() {
    let found = rank("beds", "Tomato", "Plants/Beds");

    assert_eq!(found.group(), SearchGroup::Folder);
    assert!(found.left().is_empty());
}

#[test]
fn the_name_leaves_the_other_words_for_the_text() {
    let one = rank("beds thyme compost", "Thyme", "Plants/Beds");
    let two = rank("beds thyme compost", "Thyme", "Plants");

    assert_eq!(one.group(), SearchGroup::Text);
    assert_eq!(one.left(), ["compost"]);
    assert_eq!(two.left(), ["beds", "compost"]);
    // More words in the name come first, and equal numbers leave the order to the caller.
    assert!(one < two);
    assert_eq!(two, rank("beds thyme compost", "Tomato", "Plants/Beds"));
}

#[test]
fn a_field_that_the_caller_leaves_out_does_not_count() {
    let words = SearchWords::new("beds");

    let title = SearchRank::of(&words, "Tomato", "Plants/Beds", &[SearchField::Title]);
    let folder = SearchRank::of(&words, "Beds", "Plants", &[SearchField::Folder]);

    assert_eq!(title.left(), ["beds"]);
    assert_eq!(folder.left(), ["beds"]);
}
