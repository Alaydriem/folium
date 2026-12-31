use std::collections::BTreeMap;
use std::sync::Arc;

use common::structs::{
    AppEvent, FolderLook, FolderLookChange, LookColor, LookData, LookIcon, RepoPath, SetLook,
};
use folium_lib::services::look::LookService;

use crate::services::files::fixture::Fixture;
use crate::services::links::links_fixture::LinksFixture;

const FILE: &str = ".folium/look.json";

impl LinksFixture {
    // A new service each time, as after a restart: nothing comes from memory.
    fn look(&self) -> Arc<LookService> {
        LookService::new_shared(self.base.repos.clone(), self.base.events.clone())
    }

    async fn look_data(&self) -> LookData {
        self.look().get(Fixture::REPO).await.unwrap()
    }

    async fn pin(&self, path: &str) {
        self.look()
            .set_pin(Fixture::REPO, Fixture::path(path), true)
            .await
            .unwrap();
    }

    async fn cover(&self, path: &str, cover: &str) {
        self.look()
            .set_cover(
                Fixture::REPO,
                Fixture::path(path),
                Some(Fixture::path(cover)),
            )
            .await
            .unwrap();
    }

    async fn mark(&self, path: &str, marked: bool) {
        self.look()
            .mark_set(Fixture::REPO, Fixture::path(path), marked)
            .await
            .unwrap();
    }

    async fn set_cover_of(&self, path: &str, cover: Option<&str>) -> Result<(), anyhow::Error> {
        self.look()
            .choose_set_cover(Fixture::REPO, Fixture::path(path), cover.map(Fixture::path))
            .await
    }

    // Each set with its cover.
    async fn sets(&self) -> Vec<(String, Option<String>)> {
        let sets = self.look_data().await.sets;
        sets.into_iter()
            .map(|(path, set)| (path, set.cover))
            .collect()
    }

    fn file_json(&self) -> serde_json::Value {
        serde_json::from_str(&self.text(FILE)).unwrap()
    }

    async fn color(&self, path: &str, color: Option<LookColor>) {
        let path = Fixture::path(path);
        self.look()
            .set_folder(Fixture::REPO, FolderLookChange::Color { path, color })
            .await
            .unwrap();
    }

    async fn icon(&self, path: &str, icon: Option<LookIcon>) {
        let path = Fixture::path(path);
        self.look()
            .set_folder(Fixture::REPO, FolderLookChange::Icon { path, icon })
            .await
            .unwrap();
    }

    async fn hide(&self, path: &str, hidden: bool) {
        let path = Fixture::path(path);
        self.look()
            .set_folder(Fixture::REPO, FolderLookChange::Hidden { path, hidden })
            .await
            .unwrap();
    }

    async fn hidden(&self) -> Vec<String> {
        let folders = self.look_data().await.folders;
        folders
            .into_iter()
            .filter_map(|(path, look)| look.hidden.then_some(path))
            .collect()
    }

    async fn move_to(&self, from: &str, to: &str) -> Result<(), anyhow::Error> {
        self.links
            .rename(
                Fixture::REPO,
                Fixture::path(from),
                Fixture::path(to),
                Vec::new(),
            )
            .await
            .map(drop)
    }

    fn damaged_copies(&self) -> Vec<String> {
        let mut names = self.base.names();
        names.retain(|name| name.starts_with(".folium/look-damaged-"));
        names
    }
}

#[tokio::test]
async fn set_values_are_read_again_and_no_note_changes() {
    let fixture = LinksFixture::new(&[("Garden/Roses.md", "red\r\n"), ("Garden/rose.png", "x")]);
    assert_eq!(fixture.look_data().await, LookData::default());

    fixture.icon("Garden", Some(LookIcon::Plant)).await;
    fixture.color("Garden", Some(LookColor::Leaf)).await;
    fixture.pin("Garden/Roses.md").await;
    fixture.pin("Garden/Roses.md").await;
    fixture.pin("Attic.md").await;
    fixture.cover("Garden/Roses.md", "Garden/rose.png").await;

    let expected = LookData {
        folders: BTreeMap::from([(
            "Garden".to_string(),
            FolderLook {
                icon: Some(LookIcon::Plant),
                color: Some(LookColor::Leaf),
                hidden: false,
            },
        )]),
        pins: vec!["Attic.md".to_string(), "Garden/Roses.md".to_string()],
        covers: BTreeMap::from([("Garden/Roses.md".to_string(), "Garden/rose.png".to_string())]),
        sets: BTreeMap::new(),
    };
    assert_eq!(fixture.look_data().await, expected);
    assert_eq!(
        fixture.base.names(),
        [FILE, "Garden/Roses.md", "Garden/rose.png"]
    );
    assert_eq!(fixture.text("Garden/Roses.md"), "red\r\n");
}

#[tokio::test]
async fn the_file_has_one_item_on_each_line_sorted_by_path() {
    let fixture = LinksFixture::new(&[]);
    fixture.pin("b.md").await;
    fixture.pin("a.md").await;
    fixture.color("Shed", Some(LookColor::Sun)).await;
    fixture.icon("Garden", Some(LookIcon::Tool)).await;
    fixture.cover("b.md", "b.png").await;

    assert_eq!(
        fixture.text(FILE),
        "{\"covers\":[\n{\"cover\":\"b.png\",\"path\":\"b.md\"}\n],\"folders\":[\n{\"icon\":\"tool\",\"path\":\"Garden\"},\n{\"color\":\"Sun\",\"path\":\"Shed\"}\n],\"pins\":[\n\"a.md\",\n\"b.md\"\n]}\n"
    );
}

#[tokio::test]
async fn cleared_values_leave_nothing_behind() {
    let fixture = LinksFixture::new(&[]);
    fixture.icon("Garden", Some(LookIcon::Star)).await;
    fixture.color("Garden", Some(LookColor::Clay)).await;
    fixture.pin("a.md").await;
    fixture.cover("a.md", "a.png").await;

    fixture.color("Garden", None).await;
    assert_eq!(
        fixture.look_data().await.folders["Garden"],
        FolderLook {
            icon: Some(LookIcon::Star),
            color: None,
            hidden: false,
        }
    );
    fixture.icon("Garden", None).await;
    let look = fixture.look();
    let note = Fixture::path("a.md");
    look.set_pin(Fixture::REPO, note.clone(), false)
        .await
        .unwrap();
    look.set_cover(Fixture::REPO, note, None).await.unwrap();

    assert_eq!(
        fixture.text(FILE),
        "{\"covers\":[],\"folders\":[],\"pins\":[]}\n"
    );
}

#[tokio::test]
async fn a_hidden_folder_keeps_its_color_and_stays_hidden_after_a_move() {
    let fixture = LinksFixture::new(&[("Old/deep/A.md", ""), ("Older/B.md", "")]);
    fixture.color("Old", Some(LookColor::Plum)).await;
    fixture.hide("Old", true).await;
    fixture.hide("Old/deep", true).await;

    fixture.move_to("Old", "New").await.unwrap();
    assert_eq!(fixture.hidden().await, ["New", "New/deep"]);

    fixture.hide("New", false).await;
    fixture.hide("New/deep", false).await;
    assert_eq!(
        fixture.file_json()["folders"],
        serde_json::json!([{"path": "New", "color": "Plum"}])
    );
}

#[tokio::test]
async fn a_new_folder_with_the_name_of_a_deleted_hidden_one_shows() {
    let fixture = LinksFixture::new(&[("Box/in/A.md", ""), ("Boxes/B.md", "")]);
    fixture.color("Box", Some(LookColor::Leaf)).await;
    for path in ["Box", "Box/in", "Boxes"] {
        fixture.hide(path, true).await;
    }

    let files = &fixture.base.files;
    let deleted = files.delete(Fixture::REPO, Fixture::path("Box")).await;

    assert!(deleted.is_ok());
    assert_eq!(
        fixture.file_json()["folders"],
        serde_json::json!([
            {"path": "Box", "color": "Leaf"},
            {"path": "Boxes", "hidden": true},
        ])
    );
}

#[tokio::test]
async fn a_rename_of_a_note_moves_its_pin_and_its_cover() {
    let fixture = LinksFixture::new(&[("Old.md", ""), ("Older.md", ""), ("p.png", "")]);
    fixture.pin("Old.md").await;
    fixture.pin("Older.md").await;
    fixture.cover("Old.md", "p.png").await;

    fixture.move_to("Old.md", "New.md").await.unwrap();

    let look = fixture.look_data().await;
    assert_eq!(look.pins, ["New.md", "Older.md"]);
    assert_eq!(
        look.covers,
        BTreeMap::from([("New.md".to_string(), "p.png".to_string())])
    );
}

#[tokio::test]
async fn a_move_of_a_folder_moves_the_entries_below_it_and_the_pictures() {
    let fixture =
        LinksFixture::new(&[("Old/deep/A.md", ""), ("Old/p.png", ""), ("Older/B.md", "")]);
    fixture.color("Old", Some(LookColor::Plum)).await;
    fixture.icon("Old/deep", Some(LookIcon::Book)).await;
    fixture.color("Older", Some(LookColor::Water)).await;
    fixture.pin("Old/deep/A.md").await;
    fixture.cover("Older/B.md", "Old/p.png").await;

    fixture.move_to("Old", "Far/New").await.unwrap();

    let look = fixture.look_data().await;
    let folders: Vec<&str> = look.folders.keys().map(String::as_str).collect();
    assert_eq!(folders, ["Far/New", "Far/New/deep", "Older"]);
    assert_eq!(look.folders["Far/New"].color, Some(LookColor::Plum));
    assert_eq!(look.pins, ["Far/New/deep/A.md"]);
    assert_eq!(look.covers["Older/B.md"], "Far/New/p.png");
}

#[tokio::test]
async fn a_rename_takes_the_place_of_what_the_file_says_about_a_gone_note() {
    let fixture = LinksFixture::new(&[("Old.md", "")]);
    fixture.cover("Old.md", "new.png").await;
    fixture.cover("Gone.md", "gone.png").await;

    fixture.move_to("Old.md", "Gone.md").await.unwrap();

    assert_eq!(
        fixture.look_data().await.covers,
        BTreeMap::from([("Gone.md".to_string(), "new.png".to_string())])
    );
}

#[cfg(windows)]
#[tokio::test]
async fn a_look_file_that_cannot_be_written_undoes_the_rename() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = LinksFixture::new(&[("A.md", "[[Old]]"), ("Old.md", "")]);
    let layout = "{\"placed\":[{\"path\":\"Old.md\",\"x\":1.0,\"y\":2.0}]}";
    fixture.base.write(".folium/graph.json", layout.as_bytes());
    fixture.pin("Old.md").await;
    let held = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(fixture.base.on_disk(FILE))
        .unwrap();

    let done = fixture.move_to("Old.md", "New.md").await;

    drop(held);
    assert!(done.is_err());
    assert!(fixture.base.on_disk("Old.md").exists());
    assert_eq!(fixture.text("A.md"), "[[Old]]");
    assert!(
        fixture
            .text(".folium/graph.json")
            .contains("\"path\":\"Old.md\"")
    );
    assert_eq!(fixture.look_data().await.pins, ["Old.md"]);
}

#[tokio::test]
async fn a_delete_removes_the_pin_and_a_restore_is_safe() {
    let fixture = LinksFixture::new(&[("Box/A.md", "a"), ("Box/B.md", "b"), ("Boxes.md", "")]);
    fixture.pin("Box/A.md").await;
    fixture.pin("Box/B.md").await;
    fixture.pin("Boxes.md").await;
    fixture.cover("Box/A.md", "p.png").await;
    fixture.color("Box", Some(LookColor::Leaf)).await;

    let files = &fixture.base.files;
    let note = files.delete(Fixture::REPO, Fixture::path("Box/A.md")).await;
    assert_eq!(fixture.look_data().await.pins, ["Box/B.md", "Boxes.md"]);
    let folder = files.delete(Fixture::REPO, Fixture::path("Box")).await;
    assert_eq!(fixture.look_data().await.pins, ["Boxes.md"]);

    for item in [folder.unwrap(), note.unwrap()] {
        let restored = fixture.base.trash.restore(Fixture::REPO, &item.id).await;
        assert_eq!(restored.unwrap(), item.path);
    }
    let look = fixture.look_data().await;
    assert_eq!(fixture.text("Box/A.md"), "a");
    assert_eq!(look.pins, ["Boxes.md"]);
    // The cover and the color come back with the entry.
    assert_eq!(look.covers["Box/A.md"], "p.png");
    assert_eq!(look.folders["Box"].color, Some(LookColor::Leaf));
}

#[tokio::test]
async fn a_damaged_look_file_is_kept_as_a_copy_and_gives_defaults() {
    let damaged = b"<<<<<<< HEAD\n{\"pins\":[";
    let fixture = LinksFixture::new(&[("Old.md", "")]);
    fixture.base.write(FILE, damaged);

    // A rename and a delete leave it as it is.
    fixture.move_to("Old.md", "New.md").await.unwrap();
    let files = &fixture.base.files;
    files
        .delete(Fixture::REPO, Fixture::path("New.md"))
        .await
        .unwrap();
    assert_eq!(fixture.base.read(FILE), damaged);

    assert_eq!(fixture.look_data().await, LookData::default());
    assert_eq!(fixture.look_data().await, LookData::default());
    fixture.pin("a.md").await;

    let copies = fixture.damaged_copies();
    assert_eq!(copies.len(), 1);
    assert_eq!(fixture.base.read(&copies[0]), damaged);
    assert_eq!(fixture.look_data().await.pins, ["a.md"]);
}

#[tokio::test]
async fn what_a_newer_version_wrote_is_not_damage_and_is_not_lost() {
    let fixture = LinksFixture::new(&[("Garden/A.md", "")]);
    let newer = "{\"folders\":[{\"path\":\"Garden\",\"icon\":\"rocket\",\"color\":\"Neon\",\"glow\":2},{\"note\":\"no path\"}],\"pins\":[{\"path\":\"a.md\",\"label\":\"x\"}],\"later\":{\"b\":1}}";
    fixture.base.write(FILE, newer.as_bytes());

    let look = fixture.look_data().await;
    assert_eq!(look.folders["Garden"], FolderLook::default());
    assert_eq!(look.pins, ["a.md"]);

    fixture.icon("Garden", Some(LookIcon::Sun)).await;
    fixture.move_to("Garden", "Yard").await.unwrap();

    assert_eq!(fixture.damaged_copies(), [""; 0]);
    let file: serde_json::Value = serde_json::from_str(&fixture.text(FILE)).unwrap();
    assert_eq!(
        file,
        serde_json::json!({
            "covers": [],
            "folders": [
                {"path": "Yard", "icon": "sun", "color": "Neon", "glow": 2},
                {"note": "no path"},
            ],
            "pins": [{"path": "a.md", "label": "x"}],
            "later": {"b": 1},
        })
    );
}

#[tokio::test]
async fn a_path_outside_the_repo_is_refused() {
    // A command takes only a checked path.
    for raw in ["../secret.png", "/secret.png", "C:/secret.png", ".git/x"] {
        let change = serde_json::json!({"kind": "Icon", "path": raw, "icon": "star"});
        assert!(serde_json::from_value::<FolderLookChange>(change).is_err());
        assert!(RepoPath::new(raw).is_err(), "{raw}");
    }

    // A path in a file that came by sync is not given to the page.
    let fixture = LinksFixture::new(&[]);
    let synced = "{\"folders\":[{\"path\":\"../x\",\"color\":\"Sun\"}],\"pins\":[\"/a.md\",\"b.md\"],\"covers\":[{\"path\":\"b.md\",\"cover\":\"../../secret.png\"}]}";
    fixture.base.write(FILE, synced.as_bytes());

    let look = fixture.look_data().await;

    assert_eq!(look.pins, ["b.md"]);
    assert!(look.folders.is_empty() && look.covers.is_empty());
}

#[cfg(unix)]
#[tokio::test]
async fn a_cover_behind_a_link_that_leaves_the_repo_is_refused() {
    let fixture = LinksFixture::new(&[("a.md", "")]);
    let outside = fixture.base.dir.path().join("outside");
    std::fs::create_dir(&outside).unwrap();
    std::os::unix::fs::symlink(&outside, fixture.base.on_disk("out")).unwrap();

    let set = fixture
        .look()
        .set_cover(
            Fixture::REPO,
            Fixture::path("a.md"),
            Some(Fixture::path("out/p.png")),
        )
        .await;

    assert!(set.is_err());
    assert_eq!(fixture.look_data().await, LookData::default());
}

#[tokio::test]
async fn the_page_hears_of_a_new_look_and_not_of_other_changes() {
    let fixture = LinksFixture::new(&[("a.md", "")]);
    let mut events = fixture.base.events.subscribe();
    let mut heard = || {
        let mut count = 0;
        while let Ok(event) = events.try_recv() {
            if let AppEvent::RepoChanged(changed) = event
                && let Some(look) = LookService::changed_by(&changed)
            {
                assert_eq!(look.repo_id, Fixture::REPO);
                count += 1;
            }
        }
        count
    };

    fixture.pin("a.md").await;
    assert_eq!(heard(), 1);
    // The pin is there already.
    fixture.pin("a.md").await;
    assert_eq!(heard(), 0);
    fixture.move_to("a.md", "b.md").await.unwrap();
    assert_eq!(heard(), 1);
    let files = &fixture.base.files;
    files
        .delete(Fixture::REPO, Fixture::path("b.md"))
        .await
        .unwrap();
    assert_eq!(heard(), 1);
    files
        .create(Fixture::REPO, None, "c".to_string())
        .await
        .unwrap();
    assert_eq!(heard(), 0);
}

fn set(path: &str, cover: Option<&str>) -> (String, Option<String>) {
    (path.to_string(), cover.map(str::to_string))
}

#[tokio::test]
async fn a_folder_is_marked_as_a_set_given_a_cover_and_unmarked() {
    let fixture = LinksFixture::new(&[("Tools/Icons/big/a.png", "x")]);
    fixture.mark("Tools/Icons", true).await;
    fixture.mark("Tools/Icons", true).await;
    assert_eq!(
        fixture.look_data().await.sets,
        BTreeMap::from([("Tools/Icons".to_string(), SetLook { cover: None })])
    );

    let cover = "Tools/Icons/big/a.png";
    fixture
        .set_cover_of("Tools/Icons", Some(cover))
        .await
        .unwrap();
    assert_eq!(fixture.sets().await, [set("Tools/Icons", Some(cover))]);

    // A set without a cover stays a set.
    fixture.set_cover_of("Tools/Icons", None).await.unwrap();
    assert_eq!(
        fixture.text(FILE),
        "{\"covers\":[],\"folders\":[],\"pins\":[],\"sets\":[\n{\"path\":\"Tools/Icons\"}\n]}\n"
    );

    fixture.mark("Tools/Icons", false).await;
    assert_eq!(
        fixture.text(FILE),
        "{\"covers\":[],\"folders\":[],\"pins\":[]}\n"
    );
}

#[tokio::test]
async fn the_cover_of_a_set_is_a_file_below_a_marked_folder() {
    let fixture = LinksFixture::new(&[("Icons/deep/a.png", "x"), ("Iconset.png", "x")]);
    fixture.mark("Icons", true).await;
    let before = fixture.text(FILE);

    for cover in ["Iconset.png", "Icons", "Icons/deep", "Icons/gone.png"] {
        let chosen = fixture.set_cover_of("Icons", Some(cover)).await;
        assert!(chosen.is_err(), "{cover}");
    }
    let unmarked = fixture
        .set_cover_of("Icons/deep", Some("Icons/deep/a.png"))
        .await;
    assert!(unmarked.is_err());
    fixture.set_cover_of("Icons/deep", None).await.unwrap();

    assert_eq!(fixture.text(FILE), before);
}

#[tokio::test]
async fn a_look_file_without_sets_reads_and_gains_only_the_set() {
    let fixture = LinksFixture::new(&[("Icons/a.png", "x"), ("Old.md", "")]);
    let older = "{\"pins\":[\"Old.md\"],\"later\":{\"b\":1}}";
    fixture.base.write(FILE, older.as_bytes());
    assert!(fixture.look_data().await.sets.is_empty());

    fixture.move_to("Old.md", "New.md").await.unwrap();
    assert!(fixture.file_json().get("sets").is_none());
    fixture.mark("Icons", true).await;

    assert_eq!(
        fixture.file_json(),
        serde_json::json!({
            "covers": [],
            "folders": [],
            "pins": ["New.md"],
            "sets": [{"path": "Icons"}],
            "later": {"b": 1},
        })
    );
}

#[tokio::test]
async fn what_a_newer_version_wrote_about_a_set_stays() {
    let fixture = LinksFixture::new(&[("Tools/Icons/a.png", "x")]);
    let newer = "{\"sets\":[{\"path\":\"Tools/Icons\",\"glow\":2},{\"note\":\"no path\"}],\"later\":{\"b\":1}}";
    fixture.base.write(FILE, newer.as_bytes());

    fixture
        .set_cover_of("Tools/Icons", Some("Tools/Icons/a.png"))
        .await
        .unwrap();
    fixture.mark("Tools/Icons", true).await;
    fixture.move_to("Tools", "Kit").await.unwrap();

    assert_eq!(
        fixture.file_json(),
        serde_json::json!({
            "covers": [],
            "folders": [],
            "pins": [],
            "sets": [
                {"path": "Kit/Icons", "cover": "Kit/Icons/a.png", "glow": 2},
                {"note": "no path"},
            ],
            "later": {"b": 1},
        })
    );
}

#[tokio::test]
async fn a_set_and_its_cover_follow_a_move() {
    let fixture = LinksFixture::new(&[("Old/Icons/a/p.png", "x")]);
    fixture.mark("Old/Icons", true).await;
    fixture
        .set_cover_of("Old/Icons", Some("Old/Icons/a/p.png"))
        .await
        .unwrap();
    // About a folder that is gone.
    fixture.mark("New/Icons", true).await;

    // The parent of the set, then the set itself.
    fixture.move_to("Old", "New").await.unwrap();
    assert_eq!(
        fixture.sets().await,
        [set("New/Icons", Some("New/Icons/a/p.png"))]
    );
    fixture.move_to("New/Icons", "New/Set").await.unwrap();
    assert_eq!(
        fixture.sets().await,
        [set("New/Set", Some("New/Set/a/p.png"))]
    );

    // The cover alone, inside the set.
    fixture
        .move_to("New/Set/a/p.png", "New/Set/q.png")
        .await
        .unwrap();
    assert_eq!(
        fixture.sets().await,
        [set("New/Set", Some("New/Set/q.png"))]
    );

    // Out of the set: the set stays without it.
    fixture.move_to("New/Set/q.png", "q.png").await.unwrap();
    assert_eq!(
        fixture.file_json()["sets"],
        serde_json::json!([{"path": "New/Set"}])
    );
}

#[tokio::test]
async fn a_delete_removes_the_sets_below_and_a_deleted_cover() {
    let fixture = LinksFixture::new(&[("Box/In/a.png", "x"), ("Boxes/b.png", "x")]);
    fixture.mark("Box", true).await;
    fixture.mark("Box/In", true).await;
    fixture.mark("Boxes", true).await;
    fixture
        .set_cover_of("Boxes", Some("Boxes/b.png"))
        .await
        .unwrap();

    let files = &fixture.base.files;
    files
        .delete(Fixture::REPO, Fixture::path("Box"))
        .await
        .unwrap();
    assert_eq!(fixture.sets().await, [set("Boxes", Some("Boxes/b.png"))]);

    files
        .delete(Fixture::REPO, Fixture::path("Boxes/b.png"))
        .await
        .unwrap();
    assert_eq!(fixture.sets().await, [set("Boxes", None)]);
}

#[tokio::test]
async fn a_synced_set_that_leads_elsewhere_is_left_out() {
    let fixture = LinksFixture::new(&[("B/p.png", "x")]);
    let synced = "{\"sets\":[{\"path\":\"../x\"},{\"path\":\"/a\"},{\"path\":\"\"},{\"path\":\"A\",\"cover\":\"B/p.png\"},{\"path\":\"C\",\"cover\":\"C/../../secret.png\"},{\"path\":\"D\",\"cover\":\"D\"}]}";
    fixture.base.write(FILE, synced.as_bytes());

    assert_eq!(
        fixture.sets().await,
        [set("A", None), set("C", None), set("D", None)]
    );

    // A move does not clear a cover that it did not take out of a set.
    fixture.move_to("B/p.png", "B/q.png").await.unwrap();
    let file = fixture.file_json();
    let items = file["sets"].as_array().unwrap();
    assert!(
        items
            .iter()
            .any(|item| item["path"] == "A" && item["cover"] == "B/q.png")
    );
}
