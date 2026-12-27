use common::request::SearchRequest;
use common::response::SearchResponse;
use common::structs::EntryKind;
use folium_lib::services::search::SearchService;

use crate::services::files::fixture::Fixture;
use crate::services::links::links_fixture::LinksFixture;

impl LinksFixture {
    async fn search(&self, query: &str) -> SearchResponse {
        let service = SearchService::new_shared(self.base.repos.clone(), self.links.clone());
        service
            .search(SearchRequest {
                query: query.to_string(),
                repo_ids: vec![Fixture::REPO.to_string()],
            })
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn a_plain_word_finds_an_accented_name() {
    let fixture = LinksFixture::new(&[("c/Océane.md", ""), ("A.md", "😀 One. Then OCÉANE came.")]);

    let response = fixture.search("oceane").await;

    assert_eq!(response.hits.len(), 2);
    let name = &response.hits[0];
    assert_eq!(
        (name.path.as_str(), name.name_match, name.at),
        ("c/Océane.md", true, None)
    );
    assert_eq!(name.excerpt, "");
    let text = &response.hits[1];
    assert_eq!(text.excerpt, "Then OCÉANE came.");
    assert_eq!(text.at, Some(13));
    assert_eq!(text.ranges, [(5, 11)]);
}

#[tokio::test]
async fn name_matches_come_first_then_the_number_of_matches() {
    let fixture = LinksFixture::new(&[
        ("few.md", "oak"),
        ("many.md", "oak oak\noak"),
        ("Oak.md", ""),
        (".attachments/oak.png", ""),
        ("none.md", "ash"),
    ]);

    let response = fixture.search("OAK").await;

    let paths: Vec<&str> = response.hits.iter().map(|hit| hit.path.as_str()).collect();
    assert_eq!(
        paths,
        ["Oak.md", ".attachments/oak.png", "many.md", "few.md"]
    );
    assert_eq!(response.hits[1].kind, EntryKind::Image);
    assert_eq!(response.matches, 4);
    assert_eq!(response.notes, 3);
}

#[tokio::test]
async fn special_characters_are_searched_as_they_are() {
    let fixture = LinksFixture::new(&[("A.md", "a (b*) [[c]] ?\nab")]);

    for query in ["(b*)", "[[c", " ?"] {
        assert_eq!(fixture.search(query).await.matches, 1, "{query}");
    }
    assert_eq!(fixture.search("a.b").await.matches, 0);
    assert_eq!(fixture.search("  ").await.hits, []);
}

#[tokio::test]
async fn the_mark_of_the_last_letter_is_part_of_the_match() {
    let fixture = LinksFixture::new(&[("A.md", "Cafe\u{301} now")]);

    let response = fixture.search("cafe").await;

    assert_eq!(response.hits[0].ranges, [(0, 5)]);
}
