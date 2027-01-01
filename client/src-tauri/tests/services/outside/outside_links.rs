use std::fs;
use std::sync::Arc;

use common::structs::{Repo, RepoSettings, ResolvedLink};
use folium_lib::services::artifacts::ArtifactStorage;
use folium_lib::services::links::LinkService;
use folium_lib::services::read_notes::ReadNotes;

use super::soil_logger::SoilLogger;
use crate::services::files::fixture::Fixture;

// The outside repo, and two notebooks of which each can hold a note.
struct Linked {
    soil: SoilLogger,
    links: Arc<LinkService>,
}

impl Linked {
    const GARDEN: &'static str = "garden";
    const ALLOTMENT: &'static str = "allotment";

    fn new(files: &[(&str, &str)], garden: &[&str], allotment: &[&str]) -> Self {
        let soil = SoilLogger::new(files);
        let base = &soil.base;
        let repos: Vec<Repo> = [(Self::GARDEN, garden), (Self::ALLOTMENT, allotment)]
            .into_iter()
            .map(|(id, notes)| {
                let root = base.dir.path().join(id);
                fs::create_dir_all(&root).unwrap();
                for note in notes {
                    SoilLogger::put(&root, note, "beds\n");
                }
                Repo {
                    id: id.to_string(),
                    name: id.to_string(),
                    root: root.to_string_lossy().into_owned(),
                    missing: false,
                    settings: RepoSettings::default(),
                }
            })
            .collect();
        let list = serde_json::to_vec(&repos).unwrap();
        fs::write(base.data.join("repos.json"), list).unwrap();
        let storage = ArtifactStorage::new_shared(
            base.dir.path().join("artifact_storage"),
            ArtifactStorage::DELAY,
        );
        let links = LinkService::new_shared(
            base.repos.clone(),
            base.files.clone(),
            base.events.clone(),
            base.shutdown.clone(),
            storage,
            base.data.clone(),
            ReadNotes::new_shared(
                base.repos.clone(),
                base.events.clone(),
                base.data.clone(),
                base.shutdown.clone(),
            ),
        );
        Self { soil, links }
    }

    async fn resolve(&self, raw: &str) -> ResolvedLink {
        let from = SoilLogger::path(SoilLogger::NOTE);
        self.links
            .resolve(&self.soil.id, raw.to_string(), from)
            .await
            .unwrap()
    }

    // The path below the top folder, which is all that such a link gives.
    async fn path(&self, raw: &str) -> Option<String> {
        let link = self.resolve(raw).await;
        assert!(link.places.is_empty(), "{raw}");
        link.path
    }

    async fn places(&self, raw: &str) -> Vec<(String, String)> {
        let link = self.resolve(raw).await;
        assert_eq!(link.path, None, "{raw}");
        link.places
            .into_iter()
            .map(|place| (place.repo_id, place.path))
            .collect()
    }

    fn place(repo_id: &str, path: &str) -> (String, String) {
        (repo_id.to_string(), path.to_string())
    }
}

#[tokio::test]
async fn links_from_a_note_give_the_path_from_the_top_folder() {
    let linked = Linked::new(
        &[
            ("docs/plan.md", "plan\n"),
            ("CHANGELOG.md", "changes\n"),
            ("docs/beds/north bed.md", "north\n"),
            ("tools/probe.png", "png"),
        ],
        &[],
        &[],
    );

    for (raw, path) in [
        ("plan.md", "docs/plan.md"),
        ("[changes](../CHANGELOG.md)", "CHANGELOG.md"),
        ("Plan", "docs/plan.md"),
        ("[[Plan]]", "docs/plan.md"),
        ("[plan](Plan)", "docs/plan.md"),
        ("[[CHANGELOG]]", "CHANGELOG.md"),
        ("[north](beds/north%20bed.md)", "docs/beds/north bed.md"),
        ("[[beds/north bed]]", "docs/beds/north bed.md"),
        ("![probe](../tools/probe.png)", "tools/probe.png"),
    ] {
        assert_eq!(linked.path(raw).await.as_deref(), Some(path), "{raw}");
    }
    let headed = linked.resolve("[[plan#Beds]]").await;
    assert_eq!(headed.heading.as_deref(), Some("Beds"));
}

#[tokio::test]
async fn a_link_out_of_the_top_folder_or_to_something_hidden_gives_nothing() {
    let linked = Linked::new(&[("docs/.draft.md", "seed\n")], &[], &[]);
    fs::write(linked.soil.top.join(".git").join("config.md"), "seed\n").unwrap();
    SoilLogger::put(linked.soil.base.dir.path(), "above.md", "seed\n");

    for raw in [
        "[above](../../above.md)",
        "[[../../above]]",
        "[git](../.git/config.md)",
        "[[.git/config]]",
        "[draft](.draft.md)",
        "[[.draft]]",
        "[folder](../docs)",
        "[web](https://example.invalid/plan.md)",
    ] {
        assert_eq!(linked.path(raw).await, None, "{raw}");
    }
}

#[tokio::test]
async fn a_name_that_is_not_in_the_folder_gives_the_note_of_a_notebook() {
    let linked = Linked::new(&[], &["beds/Water plan.md"], &[]);

    assert_eq!(
        linked.places("[[Water plan]]").await,
        vec![Linked::place(Linked::GARDEN, "beds/Water plan.md")]
    );
}

#[tokio::test]
async fn two_notebooks_with_the_name_give_two_places() {
    let linked = Linked::new(&[], &["Water plan.md"], &["old/Water plan.md"]);

    assert_eq!(
        linked.places("[[water plan]]").await,
        vec![
            Linked::place(Linked::GARDEN, "Water plan.md"),
            Linked::place(Linked::ALLOTMENT, "old/Water plan.md"),
        ]
    );
}

#[tokio::test]
async fn a_name_with_no_match_gives_neither_and_an_address_asks_no_notebook() {
    let linked = Linked::new(&[], &["Water plan.md"], &[]);

    for raw in ["[[Seed list]]", "[water](Water%20plan.md)"] {
        assert!(linked.places(raw).await.is_empty(), "{raw}");
    }
}

#[tokio::test]
async fn a_file_beside_the_note_wins_over_a_notebook() {
    let linked = Linked::new(&[("docs/Water plan.md", "here\n")], &["Water plan.md"], &[]);

    let path = linked.path("[[Water plan]]").await;

    assert_eq!(path.as_deref(), Some("docs/Water plan.md"));
}

#[tokio::test]
async fn an_outside_place_that_is_not_known_is_refused() {
    let linked = Linked::new(&[], &[], &[]);

    let from = Fixture::path(SoilLogger::NOTE);
    let resolved = linked
        .links
        .resolve("outside:none", "plan.md".to_string(), from)
        .await;

    assert!(resolved.is_err());
}

// A repo that is a notebook only in part: notebooks in folders of the outside repo.
impl Linked {
    fn notebook(&self, id: &str, folder: &str) {
        let list = self.soil.base.data.join("repos.json");
        let mut repos: Vec<Repo> = serde_json::from_slice(&fs::read(&list).unwrap()).unwrap();
        repos.push(Repo {
            id: id.to_string(),
            name: id.to_string(),
            root: self.soil.top.join(folder).to_string_lossy().into_owned(),
            missing: false,
            settings: RepoSettings::default(),
        });
        fs::write(list, serde_json::to_vec(&repos).unwrap()).unwrap();
    }
}

#[tokio::test]
async fn a_link_to_a_note_of_a_notebook_in_the_repo_gives_that_note() {
    let linked = Linked::new(
        &[
            ("handbook/Plan.md", "plan\n"),
            ("handbook/beds/North.md", "north\n"),
        ],
        &[],
        &[],
    );
    linked.notebook("handbook", "handbook");
    linked.notebook("beds", "handbook/beds");

    for (raw, repo_id, path) in [
        ("[plan](../handbook/Plan.md)", "handbook", "Plan.md"),
        ("[[../handbook/Plan]]", "handbook", "Plan.md"),
        ("[north](../handbook/beds/North.md)", "beds", "North.md"),
    ] {
        let wanted = vec![Linked::place(repo_id, path)];
        assert_eq!(linked.places(raw).await, wanted, "{raw}");
    }
}

#[tokio::test]
async fn a_picture_a_page_and_other_files_of_such_a_notebook_keep_their_path() {
    let linked = Linked::new(
        &[
            ("handbook/bed.png", "png"),
            ("handbook/rain.html", "<p>rain</p>"),
            ("handbook/sheet.pdf", "sheet"),
        ],
        &[],
        &[],
    );
    linked.notebook("handbook", "handbook");

    for (raw, path) in [
        ("![bed](../handbook/bed.png)", "handbook/bed.png"),
        ("![rain](../handbook/rain.html)", "handbook/rain.html"),
        ("[sheet](../handbook/sheet.pdf)", "handbook/sheet.pdf"),
    ] {
        assert_eq!(linked.path(raw).await.as_deref(), Some(path), "{raw}");
    }
}

#[tokio::test]
async fn a_file_in_a_dot_folder_links_beside_it_and_not_up_to_the_repo() {
    let linked = Linked::new(
        &[
            (".claude/plans/water.md", "water\n"),
            (".claude/plans/beds.md", "beds\n"),
            (".claude/plans/bed.png", "png"),
            ("README.md", "readme\n"),
        ],
        &[],
        &[],
    );
    let file = linked
        .soil
        .top
        .join(".claude")
        .join("plans")
        .join("water.md");
    let (id, from) = linked.soil.base.repos.outside().place_of(&file).unwrap();

    for (raw, path) in [
        ("[[beds]]", Some("plans/beds.md")),
        ("![bed](bed.png)", Some("plans/bed.png")),
        ("[up](../../README.md)", None),
    ] {
        let link = linked
            .links
            .resolve(&id, raw.to_string(), from.clone())
            .await
            .unwrap();
        assert_eq!(link.path.as_deref(), path, "{raw}");
    }
}

#[tokio::test]
async fn an_outside_note_lists_where_its_own_links_go_and_no_incoming_ones() {
    let text = "# Beds\r\n\r\n[Plan](plan.md) ![bed](bed.png) [[Water plan]] [gone](gone.md)\r\n";
    let linked = Linked::new(
        &[
            (SoilLogger::NOTE, text),
            ("docs/plan.md", "[back](README.md)\n"),
            ("docs/bed.png", "png"),
        ],
        &["Water plan.md"],
        &[],
    );
    let note = SoilLogger::path(SoilLogger::NOTE);

    let links = linked
        .links
        .note_links(&linked.soil.id, note)
        .await
        .unwrap();

    let found: Vec<(&str, Option<&str>, Option<&str>)> = links
        .outgoing
        .iter()
        .map(|link| {
            let place = link.place.as_ref().map(|place| place.repo_id.as_str());
            (link.raw.as_str(), link.to_path.as_deref(), place)
        })
        .collect();
    assert_eq!(
        found,
        vec![
            ("[Plan](plan.md)", Some("docs/plan.md"), None),
            ("[bed](bed.png)", Some("docs/bed.png"), None),
            ("[[Water plan]]", None, Some(Linked::GARDEN)),
            ("[gone](gone.md)", None, None),
        ]
    );
    assert!(links.incoming.is_empty());
    assert!(!linked.soil.top.join(".folium").exists());
}

#[cfg(windows)]
#[tokio::test]
async fn a_junction_that_leads_out_of_the_top_folder_gives_nothing() {
    use common::request::{MergeRequest, SaveRequest};
    use common::structs::LineEnd;
    use folium_lib::services::artifacts::ArtifactProtocol;

    let linked = Linked::new(&[], &[], &[]);
    let soil = &linked.soil;
    let elsewhere = soil.base.dir.path().join("elsewhere");
    for (name, text) in [("secret.md", "seed\n"), ("page.html", "<p>seed</p>")] {
        SoilLogger::put(&elsewhere, name, text);
    }
    let out = soil.top.join("docs").join("out");
    SoilLogger::junction(&out, &elsewhere);
    let files = &soil.base.files;
    let note = || SoilLogger::path("docs/out/secret.md");

    let open = files.open(&soil.id, note()).await.is_err();
    let save = SaveRequest {
        path: note(),
        base_version: "any".to_string(),
        edits: vec![Fixture::edit(0, 0, "x")],
    };
    let save = files.save(&soil.id, save).await.is_err();
    let merge = MergeRequest {
        path: note(),
        base_text: "a".to_string(),
        my_text: "b".to_string(),
        line_end: LineEnd::Lf,
        bom: false,
    };
    let merge = files.merge(&soil.id, merge).await.is_err();
    let link = linked.path("[secret](out/secret.md)").await;
    let protocol = ArtifactProtocol::new_shared(soil.base.repos.clone());
    let page = SoilLogger::path("docs/out/page.html");
    let access = protocol.access(&soil.id, &page).is_err();

    fs::remove_dir(&out).unwrap();
    assert_eq!((open, save, merge, access), (true, true, true, true));
    assert_eq!(link, None);
    assert_eq!(fs::read(elsewhere.join("secret.md")).unwrap(), b"seed\n");
    assert_eq!(fs::read_dir(&elsewhere).unwrap().count(), 2);
}

#[tokio::test]
async fn an_outside_picture_in_a_hidden_folder_is_found_by_its_path() {
    let linked = Linked::new(
        &[
            (".github/assets/bed.svg", "<svg/>"),
            (".github/note.md", "note\n"),
            (".folium/bed.png", "png"),
        ],
        &[],
        &[],
    );

    for (raw, found) in [
        (
            "![a](../.github/assets/bed.svg)",
            Some(".github/assets/bed.svg"),
        ),
        ("![a](../.folium/bed.png)", None),
        ("[a](../.github/note.md)", None),
        ("[[.github/assets/bed.svg]]", None),
    ] {
        assert_eq!(linked.path(raw).await.as_deref(), found, "{raw}");
    }
}
