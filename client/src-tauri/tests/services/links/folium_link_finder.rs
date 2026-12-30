use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use common::response::{LinkAnswer, LinkPlace};
use common::structs::{EntryKind, Repo, RepoSettings};
use folium_lib::services::links::FoliumLinkFinder;
use folium_lib::services::look::LookService;

use crate::services::files::fixture::Fixture;

// The fixture's notebook "Test" and the finder that reads it.
struct Garden {
    base: Fixture,
}

impl Garden {
    fn new() -> Self {
        let base = Fixture::new();
        base.write("Beds/Tomatoes.md", b"red");
        Self { base }
    }

    fn looks(&self) -> Arc<LookService> {
        LookService::new_shared(self.base.repos.clone(), self.base.events.clone())
    }

    async fn find(&self, text: &str) -> LinkAnswer {
        let finder = FoliumLinkFinder::new(self.base.repos.clone(), self.looks());
        finder.find(text).await.unwrap()
    }

    async fn link(&self, path: &str) -> LinkAnswer {
        self.find(&format!("folium://notebook/Test/f/{path}")).await
    }

    // The kind and the real path of the one file that a link finds.
    async fn found(&self, path: &str) -> (String, EntryKind) {
        match self.link(path).await {
            LinkAnswer::Found { place } => (place.path, place.kind),
            other => panic!("{path}: {other:?}"),
        }
    }

    async fn nothing(&self, path: &str) {
        let answer = self.link(path).await;
        assert!(
            matches!(answer, LinkAnswer::NoFile { .. }),
            "{path}: {answer:?}"
        );
    }

    // Writes the list of notebooks again, with more notebooks beside the first.
    fn also(&self, others: &[(&str, &str)]) -> Vec<PathBuf> {
        let mut repos = vec![Self::repo(Fixture::REPO, "Test", &self.base.root)];
        let mut roots = Vec::new();
        for (id, name) in others {
            let root = self.base.dir.path().join(id);
            fs::create_dir_all(&root).unwrap();
            repos.push(Self::repo(id, name, &root));
            roots.push(root);
        }
        let list = serde_json::to_vec(&repos).unwrap();
        fs::write(self.base.data.join("repos.json"), list).unwrap();
        roots
    }

    fn repo(id: &str, name: &str, root: &std::path::Path) -> Repo {
        Repo {
            id: id.to_string(),
            name: name.to_string(),
            root: root.to_string_lossy().into_owned(),
            missing: false,
            settings: RepoSettings::default(),
        }
    }
}

#[tokio::test]
async fn a_note_is_found_with_and_without_md_and_with_either_letter() {
    let garden = Garden::new();
    let note = ("Beds/Tomatoes.md".to_string(), EntryKind::Note);

    assert_eq!(garden.found("Beds/Tomatoes.md").await, note);
    assert_eq!(garden.found("Beds/Tomatoes").await, note);
    let as_artifact = garden.find("folium://notebook/Test/a/Beds/Tomatoes").await;
    assert!(matches!(as_artifact, LinkAnswer::Found { .. }));
}

#[tokio::test]
async fn the_place_has_the_letters_of_the_disk_and_the_time_of_the_file() {
    let garden = Garden::new();

    let LinkAnswer::Found { place } = garden.link("beds/TOMATOES").await else {
        panic!("the note is there");
    };

    assert_eq!(place.repo_id, Fixture::REPO);
    assert_eq!(place.path, "Beds/Tomatoes.md");
    assert!(place.modified_ms > 0);
}

#[tokio::test]
async fn a_folder_counts_only_when_it_is_one_artifact() {
    let garden = Garden::new();
    garden.base.write("Pond/index.html", b"<p>pond</p>");
    garden.base.write("Shed/index.html", b"<p>shed</p>");
    garden
        .looks()
        .mark_set(Fixture::REPO, Fixture::path("Pond"), true)
        .await
        .unwrap();

    assert_eq!(
        garden.found("Pond").await,
        ("Pond".to_string(), EntryKind::Folder)
    );
    garden.nothing("Shed").await;
    garden.nothing("Beds").await;
}

#[tokio::test]
async fn a_note_beside_an_unmarked_folder_of_its_name_is_found() {
    let garden = Garden::new();
    garden.base.write("Beds.md", b"all beds");

    assert_eq!(garden.found("Beds").await.0, "Beds.md");
}

#[tokio::test]
async fn no_link_reaches_outside_the_notebook() {
    let garden = Garden::new();
    fs::write(garden.base.dir.path().join("outside.md"), b"other").unwrap();
    let full = garden.base.dir.path().join("outside.md");

    garden.nothing("../outside.md").await;
    garden.nothing("Beds/%2e%2e%2f%2e%2e%2foutside.md").await;
    garden.nothing("..%5coutside.md").await;
    garden.nothing("Beds%5cTomatoes.md").await;
    garden.nothing("%2Foutside.md").await;
    garden.nothing(&full.to_string_lossy()).await;
}

#[tokio::test]
async fn a_hidden_name_is_not_found_except_below_the_attachments() {
    let garden = Garden::new();
    garden.base.write(".folium/look.json", b"{}");
    garden.base.write("Beds/.seeds.md", b"hidden");
    // The fixture refuses to write below `.git`.
    fs::create_dir_all(garden.base.root.join(".git")).unwrap();
    fs::write(garden.base.root.join(".git/config"), b"config").unwrap();
    garden
        .base
        .write("Beds/.attachments/Tomatoes.md/leaf.png", b"leaf");

    garden.nothing(".folium/look.json").await;
    garden.nothing("Beds/.seeds.md").await;
    garden.nothing("Beds/.seeds").await;
    garden.nothing(".git/config").await;
    garden.nothing(".GIT/config").await;
    let leaf = garden.found("Beds/.attachments/Tomatoes.md/leaf.png").await;
    assert_eq!(leaf.1, EntryKind::Image);
}

#[tokio::test]
async fn an_answer_without_a_file_names_the_file_and_the_notebook() {
    let garden = Garden::new();

    let answer = garden.find("folium://notebook/test/f/Beds/Leeks.md").await;

    assert_eq!(
        answer,
        LinkAnswer::NoFile {
            notebook: "Test".to_string(),
            name: "Leeks.md".to_string(),
        }
    );
}

#[tokio::test]
async fn an_unknown_notebook_and_an_unreadable_link_say_so() {
    let garden = Garden::new();

    assert_eq!(
        garden.find("folium://notebook/Orchard/f/Tomatoes.md").await,
        LinkAnswer::NoNotebook {
            notebook: "Orchard".to_string()
        }
    );
    assert_eq!(
        garden.find("folium://notebook/Test").await,
        LinkAnswer::Unreadable
    );
}

#[tokio::test]
async fn two_notebooks_of_one_name_are_asked_about_only_when_both_have_the_file() {
    let garden = Garden::new();
    let others = garden.also(&[("second", "test")]);

    assert_eq!(garden.found("Beds/Tomatoes").await.0, "Beds/Tomatoes.md");

    fs::create_dir_all(others[0].join("Beds")).unwrap();
    fs::write(others[0].join("Beds/Tomatoes.md"), b"green").unwrap();

    let LinkAnswer::Several {
        notebook,
        name,
        places,
    } = garden.link("Beds/Tomatoes.md").await
    else {
        panic!("both have the file");
    };
    assert_eq!(notebook, "Test");
    assert_eq!(name, "Tomatoes");
    let ids: Vec<&str> = places
        .iter()
        .map(|place: &LinkPlace| place.repo_id.as_str())
        .collect();
    assert_eq!(ids, [Fixture::REPO, "second"]);
}

#[tokio::test]
async fn a_notebook_whose_folder_is_gone_is_not_there() {
    let garden = Garden::new();
    let others = garden.also(&[("second", "Test"), ("third", "Orchard")]);
    fs::remove_dir_all(&others[0]).unwrap();
    fs::remove_dir_all(&others[1]).unwrap();

    assert_eq!(garden.found("Beds/Tomatoes").await.0, "Beds/Tomatoes.md");
    assert_eq!(
        garden.find("folium://notebook/Orchard/f/Tomatoes.md").await,
        LinkAnswer::NoNotebook {
            notebook: "Orchard".to_string()
        }
    );
}

#[tokio::test]
async fn names_match_by_their_letters_however_an_accent_is_written() {
    let garden = Garden::new();
    let others = garden.also(&[("second", "Cafe\u{301}")]);
    fs::write(others[0].join("Cre\u{300}me.md"), b"cream").unwrap();

    let answer = garden
        .find("folium://notebook/CAF%C3%89/f/Cr%C3%A8me")
        .await;

    let LinkAnswer::Found { place } = answer else {
        panic!("{answer:?}");
    };
    assert_eq!(place.repo_id, "second");
    assert_eq!(place.path, "Cre\u{300}me.md");
}
