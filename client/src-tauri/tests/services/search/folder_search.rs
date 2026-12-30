use std::fs;

use common::request::SearchRequest;
use common::response::SearchResponse;
use common::structs::SearchKind;
use folium_lib::services::search::SearchService;

use super::requests::Requests;
use crate::services::links::links_fixture::LinksFixture;

// The made-up garden, asked for its folders.
struct Garden {
    fixture: LinksFixture,
}

impl Garden {
    fn new() -> Self {
        let fixture = LinksFixture::new(&[
            ("Welcome.md", ""),
            ("Map.html", ""),
            ("gate.png", ""),
            ("Beds/Water plan.md", ""),
            ("Beds/Seedlings/Basil.md", ""),
            ("Plants/Mint.md", ""),
            ("Plants/Seed orders/Spring.md", ""),
            ("Plants/Seed orders/Last year/Autumn.md", ""),
            ("Tools/Shed/Old seed lists/Peas.md", ""),
        ]);
        fs::create_dir_all(fixture.base.on_disk("Tools/Empty")).unwrap();
        Self { fixture }
    }

    fn request(query: &str) -> SearchRequest {
        let mut request = Requests::of(query);
        request.kinds = vec![SearchKind::Folder];
        request
    }

    async fn ask(&self, request: SearchRequest) -> SearchResponse {
        let base = &self.fixture.base;
        let service = SearchService::new_shared(
            base.repos.clone(),
            self.fixture.links.clone(),
            base.files.clone(),
        );
        service.search(request).await.unwrap()
    }

    async fn find(&self, query: &str) -> Vec<String> {
        Self::paths(self.ask(Self::request(query)).await)
    }

    async fn moving(&self, paths: &[&str]) -> Vec<String> {
        let mut request = Self::request("");
        request.moving = paths.iter().map(|path| path.to_string()).collect();
        Self::paths(self.ask(request).await)
    }

    fn paths(response: SearchResponse) -> Vec<String> {
        response
            .folders
            .into_iter()
            .map(|folder| folder.path)
            .collect()
    }
}

// Every folder of the garden, as the file list has them, after the top.
const ALL: [&str; 9] = [
    "",
    "Beds",
    "Beds/Seedlings",
    "Plants",
    "Plants/Seed orders",
    "Plants/Seed orders/Last year",
    "Tools",
    "Tools/Empty",
    "Tools/Shed",
];
const OLD_LISTS: &str = "Tools/Shed/Old seed lists";

#[tokio::test]
async fn words_find_folders_in_any_order() {
    let garden = Garden::new();

    for query in ["plants last", "last plants"] {
        assert_eq!(
            garden.find(query).await,
            ["Plants/Seed orders/Last year"],
            "{query}"
        );
    }
    let beds = garden.find("beds").await;
    assert_eq!(beds, ["Beds", "Beds/Seedlings"]);
}

#[tokio::test]
async fn a_name_comes_before_a_path() {
    let garden = Garden::new();

    assert_eq!(
        garden.find("seed").await,
        [
            "Plants/Seed orders",
            "Beds/Seedlings",
            OLD_LISTS,
            "Plants/Seed orders/Last year",
        ]
    );
}

#[tokio::test]
async fn a_typed_path_finds_that_folder_first() {
    let garden = Garden::new();

    for query in [
        "plants/seed orders",
        "Plants / Seed orders",
        " /plants/seed/ ",
    ] {
        assert_eq!(garden.find(query).await, ["Plants/Seed orders"], "{query}");
    }
    assert_eq!(garden.find("Beds/Seedlings").await, ["Beds/Seedlings"]);
    assert_eq!(
        garden.find("orders/last").await,
        ["Plants/Seed orders/Last year"]
    );
    // The words of one part stand in any order, and the parts do not.
    assert_eq!(
        garden.find("plants/orders seed").await,
        ["Plants/Seed orders"]
    );
    assert!(garden.find("orders/plants").await.is_empty());
    assert!(garden.find("seed orders/seed").await.is_empty());
    // A slash at an end says nothing.
    assert_eq!(garden.find("seed/").await, garden.find("seed").await);
}

#[tokio::test]
async fn the_folder_of_exactly_the_typed_path_comes_first() {
    let garden = Garden {
        fixture: LinksFixture::new(&[("Beds north/Pots/a.md", ""), ("Nórth beds/Pots/a.md", "")]),
    };

    assert_eq!(
        garden.find("north BEDS / pots").await,
        ["Nórth beds/Pots", "Beds north/Pots"]
    );
}

#[tokio::test]
async fn equal_folders_stand_by_the_length_of_the_path_then_as_in_the_file_list() {
    let garden = Garden {
        fixture: LinksFixture::new(&[
            ("Allotment/Far/Pots/a.md", ""),
            ("Beds/Pots/a.md", ""),
            ("Yard/Pots/a.md", ""),
        ]),
    };

    assert_eq!(
        garden.find("pots").await,
        ["Beds/Pots", "Yard/Pots", "Allotment/Far/Pots"]
    );
}

#[tokio::test]
async fn no_words_give_the_top_and_then_all() {
    let garden = Garden::new();

    let response = garden.ask(Garden::request("")).await;

    let files: Vec<u32> = response.folders.iter().map(|folder| folder.files).collect();
    // The top counts the notes and artifacts that stand there, and no picture.
    assert_eq!(files[..2], [2, 2]);
    let mut all = ALL.to_vec();
    all.push(OLD_LISTS);
    assert_eq!(Garden::paths(response), all);
}

#[tokio::test]
async fn folders_that_cannot_take_it_are_left_out() {
    let garden = Garden::new();
    let without = |gone: &[&str]| -> Vec<&str> {
        ALL.iter()
            .chain([&OLD_LISTS])
            .copied()
            .filter(|path| !gone.contains(path))
            .collect()
    };

    assert_eq!(
        garden.moving(&["Beds/Water plan.md"]).await,
        without(&["Beds"])
    );
    assert_eq!(
        garden.moving(&["Plants"]).await,
        without(&[
            "",
            "Plants",
            "Plants/Seed orders",
            "Plants/Seed orders/Last year"
        ])
    );
    // With several, each folder can still take one of them.
    assert_eq!(
        garden
            .moving(&["Beds/Water plan.md", "Plants/Mint.md"])
            .await,
        without(&[])
    );
    // A folder that moves is never a target, and neither is what it holds.
    assert_eq!(
        garden.moving(&["Plants", "Beds/Water plan.md"]).await,
        without(&[
            "Plants",
            "Plants/Seed orders",
            "Plants/Seed orders/Last year"
        ])
    );
}

#[tokio::test]
async fn folders_come_only_when_asked_for_and_no_limit_cuts_them() {
    let garden = Garden::new();

    let files = garden.ask(Requests::of("seed")).await;
    assert!(files.folders.is_empty());

    let mut request = Garden::request("seed");
    request.limit = 1;
    let folders = garden.ask(request.clone()).await;
    assert_eq!((folders.folders.len(), folders.hits.len()), (4, 0));

    request.kinds.push(SearchKind::Note);
    let both = garden.ask(request).await;
    assert_eq!((both.folders.len(), both.hits.len()), (4, 1));
}

#[tokio::test]
async fn a_folder_counts_notes_artifacts_and_text_files_at_any_depth() {
    let garden = Garden {
        fixture: LinksFixture::new(&[
            ("Shed/Tools.md", ""),
            ("Shed/Map.html", ""),
            ("Shed/gate.png", ""),
            ("Shed/Plans/Roof.html", ""),
            ("Shed/Plans/beds.json", "{}"),
            ("Shed/box.zip", ""),
            ("water.py", ""),
        ]),
    };

    let response = garden.ask(Garden::request("")).await;

    let files: Vec<(&str, u32)> = response
        .folders
        .iter()
        .map(|folder| (folder.path.as_str(), folder.files))
        .collect();
    assert_eq!(files, [("", 1), ("Shed", 4), ("Shed/Plans", 2)]);
}
