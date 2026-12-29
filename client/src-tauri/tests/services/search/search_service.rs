use std::fs::{self, File};
use std::time::{Duration, SystemTime};

use common::request::SearchRequest;
use common::response::SearchResponse;
use common::structs::{
    AppEvent, ChangeSource, EntryKind, Repo, RepoChanged, RepoSettings, SearchGroup, SearchKind,
};
use folium_lib::services::search::SearchService;

use super::requests::Requests;
use crate::services::files::fixture::Fixture;
use crate::services::links::links_fixture::LinksFixture;

impl LinksFixture {
    async fn search(&self, query: &str) -> SearchResponse {
        self.ask(Requests::of(query)).await
    }

    async fn ask(&self, request: SearchRequest) -> SearchResponse {
        let service = SearchService::new_shared(
            self.base.repos.clone(),
            self.links.clone(),
            self.base.files.clone(),
        );
        service.search(request).await.unwrap()
    }

    // Changed this many hours ago.
    fn age(&self, path: &str, hours: u64) {
        let file = File::options()
            .write(true)
            .open(self.base.on_disk(path))
            .unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(hours * 3600))
            .unwrap();
    }
}

struct Found;

impl Found {
    fn paths(response: &SearchResponse) -> Vec<&str> {
        response.hits.iter().map(|hit| hit.path.as_str()).collect()
    }
}

#[tokio::test]
async fn a_plain_word_finds_an_accented_name() {
    let fixture = LinksFixture::new(&[("c/Océane.md", ""), ("A.md", "😀 One. Then OCÉANE came.")]);

    let response = fixture.search("oceane").await;

    assert_eq!(response.hits.len(), 2);
    let name = &response.hits[0];
    assert_eq!(
        (name.path.as_str(), name.group, name.at),
        ("c/Océane.md", SearchGroup::Name, None)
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

    assert_eq!(
        Found::paths(&response),
        ["Oak.md", ".attachments/oak.png", "many.md", "few.md"]
    );
    assert_eq!(response.hits[1].kind, EntryKind::Image);
    assert_eq!(response.matches, 4);
    assert_eq!(response.notes, 3);
}

#[tokio::test]
async fn special_characters_are_searched_as_they_are() {
    let fixture = LinksFixture::new(&[("A.md", "a (b*) [[c]] ?\nab")]);

    for query in ["(b*)", "[[c", "\" ?\""] {
        assert_eq!(fixture.search(query).await.matches, 1, "{query}");
    }
    assert_eq!(fixture.search("a.b").await.matches, 0);
}

#[tokio::test]
async fn the_mark_of_the_last_letter_is_part_of_the_match() {
    let fixture = LinksFixture::new(&[("A.md", "Cafe\u{301} now")]);

    let response = fixture.search("cafe").await;

    assert_eq!(response.hits[0].ranges, [(0, 5)]);
}

#[tokio::test]
async fn every_word_is_found_in_the_title_the_folder_or_the_text() {
    let fixture = LinksFixture::new(&[
        ("Plants/Beds/Sowing.md", "Sow the thyme in May."),
        ("Plants/Beds/Thyme.md", ""),
        ("Plants/Beds/Mint.md", "Nothing of it."),
        ("Shed/Thyme.md", "Dry it."),
    ]);

    let response = fixture.search("beds thyme").await;

    assert_eq!(
        Found::paths(&response),
        ["Plants/Beds/Thyme.md", "Plants/Beds/Sowing.md"]
    );
    assert_eq!(response.hits[0].group, SearchGroup::Name);
    assert_eq!(response.hits[1].group, SearchGroup::Text);
    assert_eq!(response.hits[1].excerpt, "Sow the thyme in May.");
}

#[tokio::test]
async fn the_excerpt_marks_every_word_of_its_sentence() {
    let fixture = LinksFixture::new(&[("A.md", "Ash. The oak and the oaken gate. Oak.")]);

    let response = fixture.search("gate oak oaken").await;

    let hit = &response.hits[0];
    assert_eq!(hit.excerpt, "The oak and the oaken gate.");
    assert_eq!(hit.ranges, [(4, 7), (16, 21), (22, 26)]);
    assert_eq!(hit.at, Some(9));
    assert_eq!(hit.matches, 5);
}

#[tokio::test]
async fn a_word_that_only_the_folder_has_puts_a_hit_in_the_folder_group_or_the_text_group() {
    let fixture = LinksFixture::new(&[
        ("Beds/Mint.md", "Water it."),
        ("Beds/Plan.md", "Two beds by the wall."),
        ("Beds.md", ""),
    ]);

    let response = fixture.search("beds").await;

    assert_eq!(
        Found::paths(&response),
        ["Beds.md", "Beds/Plan.md", "Beds/Mint.md"]
    );
    let groups: Vec<SearchGroup> = response.hits.iter().map(|hit| hit.group).collect();
    assert_eq!(
        groups,
        [SearchGroup::Name, SearchGroup::Text, SearchGroup::Folder]
    );
}

#[tokio::test]
async fn an_empty_query_gives_the_newest_files_first() {
    let fixture = LinksFixture::new(&[("Old.md", ""), ("New.md", ""), ("b/Mid.html", "")]);
    fixture.age("Old.md", 30);
    fixture.age("b/Mid.html", 20);
    fixture.age("New.md", 10);

    let response = fixture.search("  ").await;

    assert_eq!(Found::paths(&response), ["New.md", "b/Mid.html", "Old.md"]);
    assert!(response.hits[0].modified_ms > response.hits[1].modified_ms);
    assert!(response.hits[2].modified_ms > 0);
    assert_eq!(response.matches, 0);
}

#[tokio::test]
async fn a_changed_file_has_its_new_time() {
    let fixture = LinksFixture::new(&[("Old.md", ""), ("New.md", "")]);
    fixture.age("Old.md", 30);
    fixture.age("New.md", 10);
    fixture.search("").await;

    fixture.base.write("Old.md", b"again");
    fixture.changed("Old.md");

    assert_eq!(
        Found::paths(&fixture.search("").await),
        ["Old.md", "New.md"]
    );
}

#[tokio::test]
async fn a_limit_keeps_the_best_hits_and_counts_all() {
    let fixture = LinksFixture::new(&[
        ("a.md", "oak"),
        ("b.md", "oak oak oak"),
        ("c.md", "oak oak"),
    ]);
    let mut request = Requests::of("oak");
    request.limit = 2;

    let response = fixture.ask(request).await;

    assert_eq!(Found::paths(&response), ["b.md", "c.md"]);
    assert_eq!(
        (response.found, response.matches, response.notes),
        (3, 6, 3)
    );
    assert_eq!(response.hits[1].excerpt, "oak oak");
    assert_eq!(response.hits[1].ranges, [(0, 3), (4, 7)]);
}

#[tokio::test]
async fn a_folder_keeps_to_its_files() {
    let fixture = LinksFixture::new(&[
        ("Beds/a.md", "oak"),
        ("Beds/deep/b.md", "oak"),
        ("Beds.md", "oak"),
        ("Bedstead/c.md", "oak"),
    ]);
    let mut request = Requests::of("oak");
    request.folder = Some("Beds".to_string());

    let response = fixture.ask(request).await;

    let mut paths = Found::paths(&response);
    paths.sort();
    assert_eq!(paths, ["Beds/a.md", "Beds/deep/b.md"]);
}

#[tokio::test]
async fn with_a_folder_only_the_folders_below_it_count_for_a_word() {
    let fixture = LinksFixture::new(&[
        ("Tools/Icons/leaf.html", ""),
        ("Tools/Icons/Herbs/sage.html", ""),
    ]);
    let mut request = Requests::of("icons");
    assert_eq!(fixture.ask(request.clone()).await.hits.len(), 2);

    request.folder = Some("Tools/Icons".to_string());
    assert_eq!(fixture.ask(request.clone()).await.hits.len(), 0);

    request.query = "herbs".to_string();
    let response = fixture.ask(request).await;
    assert_eq!(Found::paths(&response), ["Tools/Icons/Herbs/sage.html"]);
}

#[tokio::test]
async fn the_fields_say_where_a_word_counts() {
    let fixture = LinksFixture::new(&[("Oak/a.md", ""), ("b.md", "oak"), ("Oak.md", "")]);
    let mut request = Requests::of("oak");
    request.fields = vec![common::structs::SearchField::Title];

    assert_eq!(Found::paths(&fixture.ask(request).await), ["Oak.md"]);
}

#[tokio::test]
async fn an_artifact_is_found_by_a_word_of_its_text() {
    let fixture = LinksFixture::new(&[
        (
            "Map.html",
            "<script>quince()</script><p>The garden.<p>A quince stands here.",
        ),
        ("Note.md", "A quince."),
    ]);
    let mut request = Requests::of("quince");
    request.kinds = vec![SearchKind::Artifact];

    let response = fixture.ask(request).await;

    assert_eq!(Found::paths(&response), ["Map.html"]);
    let hit = &response.hits[0];
    assert_eq!(hit.excerpt, "A quince stands here.");
    assert_eq!(hit.ranges, [(2, 8)]);
    assert_eq!((hit.matches, hit.at), (1, None));
    assert_eq!(response.notes, 0);
}

#[tokio::test]
async fn notebooks_are_found_by_their_name() {
    let fixture = LinksFixture::new(&[("Test.md", "test")]);
    let mut request = Requests::of("tes");
    request.kinds = vec![SearchKind::Notebook];

    let response = fixture.ask(request).await;

    assert_eq!(response.notebooks, [Fixture::REPO]);
    assert_eq!((response.hits.len(), response.found), (0, 0));

    let mut request = Requests::of("walnut");
    request.kinds = vec![SearchKind::Notebook];
    assert!(fixture.ask(request).await.notebooks.is_empty());
}

#[tokio::test]
async fn the_folder_of_the_asking_note_comes_first_among_equals() {
    let fixture = LinksFixture::new(&[
        ("a/Gate.md", ""),
        ("b/Gate.md", ""),
        ("b/Here.md", ""),
        ("Say [no].md", ""),
    ]);
    fixture.age("a/Gate.md", 1);
    fixture.age("b/Gate.md", 5);
    let mut request = Requests::of("gate");

    assert_eq!(
        Found::paths(&fixture.ask(request.clone()).await),
        ["a/Gate.md", "b/Gate.md"]
    );
    request.from_path = Some("b/Here.md".to_string());
    let response = fixture.ask(request).await;

    assert_eq!(Found::paths(&response), ["b/Gate.md", "a/Gate.md"]);
    let inserts: Vec<_> = response
        .hits
        .iter()
        .map(|hit| hit.insert.as_deref())
        .collect();
    assert_eq!(inserts, [Some("[[Gate]]"), Some("[[a/Gate]]")]);
}

#[tokio::test]
async fn a_name_that_no_link_can_hold_is_left_out_for_a_link_only() {
    let fixture = LinksFixture::new(&[("Say [no].md", ""), ("Say yes.md", "")]);
    let mut request = Requests::of("say");

    assert_eq!(fixture.ask(request.clone()).await.found, 2);
    request.from_path = Some("Shed.md".to_string());
    let response = fixture.ask(request).await;

    assert_eq!(
        (Found::paths(&response), response.found),
        (vec!["Say yes.md"], 1)
    );
}

#[tokio::test]
async fn the_asking_note_is_not_among_its_own_hits() {
    let fixture = LinksFixture::new(&[("Gate.md", "gate"), ("Gate plan.md", "")]);
    let mut request = Requests::of("gate");
    request.from_path = Some("Gate.md".to_string());

    let response = fixture.ask(request.clone()).await;

    assert_eq!(Found::paths(&response), ["Gate plan.md"]);
    assert_eq!(
        (response.found, response.matches, response.notes),
        (1, 0, 1)
    );
    request.query = String::new();
    assert_eq!(Found::paths(&fixture.ask(request).await), ["Gate plan.md"]);
}

#[tokio::test]
async fn a_note_that_has_no_file_yet_still_gets_links_from_its_folder() {
    let fixture = LinksFixture::new(&[
        ("a/Twin.md", ""),
        ("b/Twin.md", ""),
        ("c/Océane.md", ""),
        ("c/.attachments/ocea.png", ""),
    ]);
    let mut request = Requests::of("ocea");
    request.from_path = Some("Inbox/.idea.md".to_string());

    let response = fixture.ask(request.clone()).await;

    let inserts: Vec<_> = response
        .hits
        .iter()
        .filter_map(|hit| hit.insert.as_deref())
        .collect();
    assert!(inserts.contains(&"[[Océane]]"), "{inserts:?}");
    assert!(inserts.contains(&"[[ocea.png]]"), "{inserts:?}");
    request.query = "twin".to_string();
    request.from_path = Some("b/Not yet.md".to_string());
    let twins = fixture.ask(request).await;
    assert_eq!(Found::paths(&twins), ["b/Twin.md", "a/Twin.md"]);
    assert_eq!(twins.hits[1].insert.as_deref(), Some("[[a/Twin]]"));
}

#[tokio::test]
async fn one_letter_gives_an_answer() {
    let fixture = LinksFixture::new(&[("A.md", "a quiet yard"), ("B.md", "")]);

    let response = fixture.search("q").await;

    assert_eq!(Found::paths(&response), ["A.md"]);
}

#[tokio::test]
async fn a_note_that_is_not_in_the_index_yet_is_found() {
    let fixture = LinksFixture::new(&[("A.md", "")]);
    fixture.search("walnut").await;

    fixture.base.write("New.md", b"A walnut.");
    fixture.changed("New.md");

    assert_eq!(Found::paths(&fixture.search("walnut").await), ["New.md"]);
}

#[tokio::test]
async fn one_notebook_whose_folder_is_gone_does_not_stop_the_others() {
    let fixture = LinksFixture::new(&[("A.md", "quince")]);
    let repo = |id: &str, name: &str, root: String| Repo {
        id: id.to_string(),
        name: name.to_string(),
        root,
        missing: false,
        settings: RepoSettings::default(),
    };
    let gone = fixture.base.dir.path().join("gone");
    let repos = vec![
        repo("gone", "Shed test", gone.to_string_lossy().into_owned()),
        repo(
            Fixture::REPO,
            "Test",
            fixture.base.root.to_string_lossy().into_owned(),
        ),
    ];
    let list = fixture.base.data.join("repos.json");
    fs::write(list, serde_json::to_vec(&repos).unwrap()).unwrap();
    let mut request = Requests::of("quince");
    request.repo_ids = vec!["gone".to_string(), Fixture::REPO.to_string()];

    assert_eq!(Found::paths(&fixture.ask(request.clone()).await), ["A.md"]);

    request.query = "test".to_string();
    request.kinds = vec![SearchKind::Notebook];
    assert_eq!(
        fixture.ask(request).await.notebooks,
        [Fixture::REPO, "gone"]
    );
}

impl LinksFixture {
    fn changed(&self, path: &str) {
        self.base.events.publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: Fixture::REPO.to_string(),
            paths: vec![path.to_string()],
            source: ChangeSource::Outside,
        }));
    }
}
