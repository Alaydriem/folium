use std::fs;

use super::links_fixture::LinksFixture;
use crate::services::files::fixture::Fixture;
use common::structs::RenamePreview;

impl LinksFixture {
    async fn rename(&self, from: &str, to: &str) -> Result<RenamePreview, anyhow::Error> {
        self.links
            .rename(
                Fixture::REPO,
                Fixture::path(from),
                Fixture::path(to),
                Vec::new(),
            )
            .await
    }
}

#[tokio::test]
async fn rename_changes_only_link_text() {
    let note = "\u{feff}a\r\nSee [[Old|the old one]] and [[Old#Part]].\nOld stays. `[[Old]]`\r[o](Old.md \"t\")\r\n";
    let fixture = LinksFixture::new(&[("A.md", note), ("Old.md", "x"), ("B.md", "[[A]]")]);

    let preview = fixture
        .links
        .rename_preview(
            Fixture::REPO,
            Fixture::path("Old.md"),
            Fixture::path("New.md"),
        )
        .await
        .unwrap();
    assert_eq!(fixture.text("A.md"), note);
    let done = fixture.rename("Old.md", "New.md").await.unwrap();

    assert_eq!(preview, done);
    assert_eq!((done.notes, done.links), (1, 3));
    assert_eq!(
        fixture.text("A.md"),
        "\u{feff}a\r\nSee [[New|the old one]] and [[New#Part]].\nOld stays. `[[Old]]`\r[o](New.md \"t\")\r\n"
    );
    assert_eq!(fixture.text("B.md"), "[[A]]");
    assert_eq!(fixture.text("New.md"), "x");
    assert!(!fixture.base.on_disk("Old.md").exists());
    assert_eq!(
        fixture.targets("A.md").await,
        vec![Some("New.md".to_string()); 3]
    );
}

#[tokio::test]
async fn rename_keeps_link_style() {
    let note = "[[Walnut]] [[Characters/Walnut]] [[Books/Lore/Characters/Walnut.md]] [[x\\|y]] [t](<Characters/Walnut.md>) [u](./Characters/Walnut.md)";
    let fixture = LinksFixture::new(&[("N.md", note), ("Characters/Walnut.md", "")]);

    fixture
        .rename("Characters/Walnut.md", "Characters/Tall Walnut.md")
        .await
        .unwrap();

    assert_eq!(
        fixture.text("N.md"),
        "[[Tall Walnut]] [[Characters/Tall Walnut]] [[Books/Lore/Characters/Tall Walnut.md]] [[x\\|y]] [t](<Characters/Tall Walnut.md>) [u](./Characters/Tall%20Walnut.md)"
    );
}

#[tokio::test]
async fn rename_folder_updates_all_links_below() {
    let fixture = LinksFixture::new(&[
        ("N.md", "[[Old/One]] [[Two]] [t](Old/deep/Two.md)"),
        ("Old/One.md", "[[deep/Two]] [n](../N.md) [[N]]"),
        ("Old/deep/Two.md", "[[One]] [n](../../N.md)"),
    ]);

    let done = fixture.rename("Old", "Far/New").await.unwrap();

    // A short name that still finds its note stays as it is.
    assert_eq!(
        fixture.text("N.md"),
        "[[Far/New/One]] [[Two]] [t](Far/New/deep/Two.md)"
    );
    assert_eq!(
        fixture.text("Far/New/One.md"),
        "[[deep/Two]] [n](../../N.md) [[N]]"
    );
    assert_eq!(
        fixture.text("Far/New/deep/Two.md"),
        "[[One]] [n](../../../N.md)"
    );
    assert_eq!((done.notes, done.links), (3, 4));
}

#[tokio::test]
async fn a_move_that_changes_what_a_name_finds_writes_a_longer_link() {
    let fixture =
        LinksFixture::new(&[("a/N.md", "[[Twin]]"), ("a/Twin.md", ""), ("b/Twin.md", "")]);

    fixture.rename("a/Twin.md", "c/Twin.md").await.unwrap();

    assert_eq!(fixture.text("a/N.md"), "[[c/Twin]]");
}

#[tokio::test]
async fn rename_when_a_note_cannot_be_written_changes_nothing() {
    let fixture = LinksFixture::new(&[("A.md", "[[Old]]"), ("B.md", "[[Old]]"), ("Old.md", "")]);
    let file = fixture.base.on_disk("B.md");
    let mut permissions = fs::metadata(&file).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&file, permissions.clone()).unwrap();

    let done = fixture.rename("Old.md", "New.md").await;

    // So the temporary folder can be removed.
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    fs::set_permissions(&file, permissions).unwrap();
    assert!(done.is_err());
    assert_eq!(fixture.text("A.md"), "[[Old]]");
    assert!(fixture.base.on_disk("Old.md").exists());
    assert!(!fixture.base.on_disk("New.md").exists());
}

#[tokio::test]
async fn the_preview_names_the_read_only_notes_that_link_to_the_file() {
    let fixture = LinksFixture::new(&[
        ("A.md", "[[Old]]"),
        ("Beds/B.md", "[[Old]]"),
        ("Beds/Old.md", ""),
        ("Old.md", ""),
        ("Beds/C.md", "[o](../Old.md)"),
    ]);
    let files = ["Beds/B.md", "Beds/C.md"].map(|path| fixture.base.on_disk(path));
    let mut permissions = fs::metadata(&files[0]).unwrap().permissions();
    permissions.set_readonly(true);
    for file in &files {
        fs::set_permissions(file, permissions.clone()).unwrap();
    }

    let file = fixture
        .links
        .rename_preview(
            Fixture::REPO,
            Fixture::path("Old.md"),
            Fixture::path("New.md"),
        )
        .await
        .unwrap();
    // A note that moves with its folder is named where it is now.
    let folder = fixture
        .links
        .rename_preview(
            Fixture::REPO,
            Fixture::path("Beds"),
            Fixture::path("Far/Beds"),
        )
        .await
        .unwrap();

    // So the temporary folder can be removed.
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    for file in &files {
        fs::set_permissions(file, permissions.clone()).unwrap();
    }
    assert_eq!(file.locked, ["Beds/B.md", "Beds/C.md"]);
    assert_eq!(folder.locked, ["Beds/C.md"]);
}

#[cfg(windows)]
#[tokio::test]
async fn a_write_that_fails_halfway_puts_every_note_back() {
    use std::os::windows::fs::OpenOptionsExt;

    let a = "\u{feff}[[Old]]\r\n";
    let fixture = LinksFixture::new(&[("A.md", a), ("B.md", "[[Old]]"), ("Old.md", "")]);
    // Others may read the file, but not replace it.
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(fixture.base.on_disk("B.md"))
        .unwrap();

    let done = fixture.rename("Old.md", "New.md").await;

    drop(held);
    assert!(done.is_err());
    assert_eq!(fixture.text("A.md"), a);
    assert_eq!(fixture.text("B.md"), "[[Old]]");
    assert!(fixture.base.on_disk("Old.md").exists());
    assert!(!fixture.base.on_disk("New.md").exists());
}

#[tokio::test]
async fn an_edit_between_the_plan_and_the_write_is_kept() {
    let fixture = LinksFixture::new(&[("A.md", "[[Old]]"), ("B.md", "[[Old]]"), ("Old.md", "")]);
    let rewriter = fixture.links.rewriter();
    let plan = rewriter
        .plan(
            Fixture::REPO,
            Fixture::path("Old.md"),
            Fixture::path("New.md"),
        )
        .await
        .unwrap();
    fixture.base.write("B.md", b"[[Old]] more");

    let done = rewriter.apply(plan, &[]).await;

    assert!(done.is_err());
    assert_eq!(fixture.text("A.md"), "[[Old]]");
    assert_eq!(fixture.text("B.md"), "[[Old]] more");
    assert!(fixture.base.on_disk("Old.md").exists());
}

const LAYOUT: &str = "{\"left_out\":[\n\"Old\",\n\"Old/deep\",\n\"Other\"\n],\"placed\":[\n{\"path\":\"Old/\",\"x\":7.0,\"y\":8.0},\n{\"path\":\"Old/A.md\",\"x\":1.0,\"y\":2.0},\n{\"path\":\"Old/deep/B.md\",\"x\":3.0,\"y\":4.0},\n{\"path\":\"Older.md\",\"x\":5.0,\"y\":6.0}\n]}\n";

#[tokio::test]
async fn rename_moves_the_placed_positions_when_no_link_changes() {
    let fixture = LinksFixture::new(&[("Old/A.md", ""), ("Old/deep/B.md", ""), ("Older.md", "")]);
    fixture.base.write(".folium/graph.json", LAYOUT.as_bytes());

    fixture.rename("Old", "Zed").await.unwrap();

    assert_eq!(
        fixture.text(".folium/graph.json"),
        "{\"left_out\":[\n\"Other\",\n\"Zed\",\n\"Zed/deep\"\n],\"placed\":[\n{\"path\":\"Older.md\",\"x\":5.0,\"y\":6.0},\n{\"path\":\"Zed/\",\"x\":7.0,\"y\":8.0},\n{\"path\":\"Zed/A.md\",\"x\":1.0,\"y\":2.0},\n{\"path\":\"Zed/deep/B.md\",\"x\":3.0,\"y\":4.0}\n]}\n"
    );
}

#[tokio::test]
async fn a_damaged_layout_file_does_not_stop_a_rename() {
    let fixture = LinksFixture::new(&[("A.md", "[[Old]]"), ("Old.md", "")]);
    fixture
        .base
        .write(".folium/graph.json", b"{\"placed\":[Old.md");

    fixture.rename("Old.md", "New.md").await.unwrap();

    assert_eq!(fixture.text(".folium/graph.json"), "{\"placed\":[Old.md");
    assert_eq!(fixture.text("A.md"), "[[New]]");
}

#[cfg(windows)]
#[tokio::test]
async fn a_layout_file_that_cannot_be_written_changes_nothing() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = LinksFixture::new(&[("A.md", "[[Old]]"), ("Old.md", "")]);
    let layout = "{\"placed\":[{\"path\":\"Old.md\",\"x\":1.0,\"y\":2.0}]}";
    fixture.base.write(".folium/graph.json", layout.as_bytes());
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(fixture.base.on_disk(".folium/graph.json"))
        .unwrap();

    let done = fixture.rename("Old.md", "New.md").await;

    drop(held);
    assert!(done.is_err());
    assert_eq!(fixture.text(".folium/graph.json"), layout);
    assert_eq!(fixture.text("A.md"), "[[Old]]");
    assert!(fixture.base.on_disk("Old.md").exists());
    assert!(!fixture.base.on_disk("New.md").exists());
}

#[tokio::test]
async fn rename_moves_the_stored_data_of_the_pages_below_a_folder() {
    let fixture = LinksFixture::new(&[("art/page.html", "x")]);
    let old = Fixture::path("art/page.html");
    fixture
        .storage
        .set(Fixture::REPO, &old, "count".into(), Some("3".into()))
        .unwrap();

    fixture.rename("art", "Art2").await.unwrap();

    let new = Fixture::path("Art2/page.html");
    let kept = fixture.storage.get(Fixture::REPO, &new, "count").unwrap();
    assert_eq!(kept.as_deref(), Some("3"));
    assert!(fixture.storage.all(Fixture::REPO, &old).unwrap().is_empty());
}

#[tokio::test]
async fn a_new_address_goes_to_the_same_file_as_before() {
    let fixture = LinksFixture::new(&[("a/N.md", "[t](x/T.md)"), ("a/b/T.md", ""), ("x/T.md", "")]);

    fixture.rename("x/T.md", "b/T.md").await.unwrap();

    assert_eq!(fixture.text("a/N.md"), "[t](../b/T.md)");
    assert_eq!(
        fixture.targets("a/N.md").await,
        [Some("b/T.md".to_string())]
    );
}

#[tokio::test]
async fn a_name_that_no_link_can_say_stops_the_rename() {
    for new in [" New.md", "No#.md"] {
        let fixture = LinksFixture::new(&[("A.md", "[[Old]]"), ("Old.md", "")]);

        let error = fixture.rename("Old.md", new).await.unwrap_err();

        assert!(error.to_string().contains("A.md"), "{error}");
        assert_eq!(fixture.text("A.md"), "[[Old]]");
        assert!(fixture.base.on_disk("Old.md").exists());
    }
}

#[tokio::test]
async fn a_markdown_link_can_say_a_name_that_a_wiki_link_cannot() {
    let fixture = LinksFixture::new(&[("A.md", "[t](Old.md)"), ("Old.md", "")]);

    fixture.rename("Old.md", "a%20#.md").await.unwrap();

    assert_eq!(fixture.text("A.md"), "[t](a%2520%23.md)");
    assert_eq!(
        fixture.targets("A.md").await,
        [Some("a%20#.md".to_string())]
    );
}

#[tokio::test]
async fn a_short_link_gets_longer_when_the_new_name_makes_it_unclear() {
    let fixture = LinksFixture::new(&[("N.md", "[[Twin]]"), ("x/Twin.md", ""), ("y/O.md", "")]);

    fixture.rename("y/O.md", "z/Twin.md").await.unwrap();

    assert_eq!(fixture.text("N.md"), "[[x/Twin]]");
}

#[tokio::test]
async fn a_path_in_other_case_follows_a_renamed_folder() {
    let fixture = LinksFixture::new(&[
        ("N.md", "[[characters/walnut]]"),
        ("Characters/Walnut.md", ""),
    ]);

    fixture.rename("Characters", "People").await.unwrap();

    assert_eq!(fixture.text("N.md"), "[[People/Walnut]]");
}

#[tokio::test]
async fn a_rename_of_only_the_case_leaves_no_old_name_behind() {
    let fixture = LinksFixture::new(&[("N.md", "[[walnut]]"), ("walnut.md", "")]);

    fixture.rename("walnut.md", "Walnut.md").await.unwrap();

    assert_eq!(fixture.text("N.md"), "[[Walnut]]");
    assert_eq!(
        fixture.targets("N.md").await,
        [Some("Walnut.md".to_string())]
    );
}

#[tokio::test]
async fn an_unread_note_is_named_and_must_be_accepted() {
    let fixture = LinksFixture::new(&[("A.md", "[[Old]]"), ("Old.md", "")]);
    fixture.base.write("Bad.md", b"[[Old]] \xff");

    let preview = fixture
        .links
        .rename_preview(
            Fixture::REPO,
            Fixture::path("Old.md"),
            Fixture::path("New.md"),
        )
        .await
        .unwrap();
    assert_eq!(preview.unread.len(), 1);
    assert_eq!(preview.unread[0].path, "Bad.md");
    assert!(!preview.unread[0].reason.is_empty());
    let refused = fixture.rename("Old.md", "New.md").await.unwrap_err();
    assert!(refused.to_string().contains("Bad.md"), "{refused}");
    assert!(fixture.base.on_disk("Old.md").exists());

    fixture
        .links
        .rename(
            Fixture::REPO,
            Fixture::path("Old.md"),
            Fixture::path("New.md"),
            vec![Fixture::path("Bad.md")],
        )
        .await
        .unwrap();

    assert_eq!(fixture.text("A.md"), "[[New]]");
    assert_eq!(fixture.base.read("Bad.md"), b"[[Old]] \xff");
}

#[cfg(windows)]
#[tokio::test]
async fn a_note_that_was_held_is_read_at_a_later_question() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = LinksFixture::new(&[("A.md", "[[B]]"), ("B.md", "")]);
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(fixture.base.on_disk("A.md"))
        .unwrap();
    assert!(fixture.of("A.md").await.outgoing.is_empty());

    drop(held);

    assert_eq!(fixture.targets("A.md").await, [Some("B.md".to_string())]);
}

// A rename that stopped after the file was moved and before anything else.
async fn half_done(fixture: &LinksFixture) {
    let rewriter = fixture.links.rewriter();
    let plan = rewriter
        .plan(
            Fixture::REPO,
            Fixture::path("Old.md"),
            Fixture::path("New.md"),
        )
        .await
        .unwrap();
    rewriter.record(&plan).unwrap();
    fs::rename(
        fixture.base.on_disk("Old.md"),
        fixture.base.on_disk("New.md"),
    )
    .unwrap();
}

#[tokio::test]
async fn a_rename_that_did_not_end_is_finished_at_start() {
    let fixture = LinksFixture::new(&[("A.md", "[[Old]]"), ("B.md", "[[Old]]"), ("Old.md", "")]);
    let layout = "{\"placed\":[{\"path\":\"Old.md\",\"x\":1.0,\"y\":2.0}]}";
    fixture.base.write(".folium/graph.json", layout.as_bytes());
    half_done(&fixture).await;
    fixture.base.write("B.md", b"[[Old]] changed since");

    fixture.links.start().await;

    assert_eq!(fixture.text("A.md"), "[[New]]");
    assert_eq!(fixture.text("B.md"), "[[Old]] changed since");
    assert!(fixture.text(".folium/graph.json").contains("New.md"));
    // The journal is gone, so nothing is done a second time.
    fixture.base.write("A.md", b"[[Old]]");
    fixture
        .links
        .rewriter()
        .recover(Fixture::REPO)
        .await
        .unwrap();
    assert_eq!(fixture.text("A.md"), "[[Old]]");
}

#[tokio::test]
async fn a_rename_that_did_not_end_is_finished_before_the_next_one() {
    let fixture = LinksFixture::new(&[("A.md", "[[Old]]"), ("Old.md", ""), ("C.md", "")]);
    half_done(&fixture).await;

    fixture.rename("C.md", "D.md").await.unwrap();

    assert_eq!(fixture.text("A.md"), "[[New]]");
}

// The notes whose text a move changes and that do not move themselves.
async fn others(fixture: &LinksFixture, from: &str, to: &str) -> Vec<String> {
    let preview = fixture
        .links
        .rename_preview(Fixture::REPO, Fixture::path(from), Fixture::path(to))
        .await
        .unwrap();
    preview.others
}

#[tokio::test]
async fn a_name_link_needs_no_change_and_a_path_link_does() {
    let fixture = LinksFixture::new(&[
        ("Beds/Water plan.md", ""),
        ("By name.md", "[[Water plan]]"),
        ("By path.md", "[[Beds/Water plan]] [[Beds/Water plan]]"),
    ]);

    let changed = others(&fixture, "Beds/Water plan.md", "Plants/Water plan.md").await;

    assert_eq!(changed, ["By path.md"]);
}

#[tokio::test]
async fn a_note_that_moves_is_not_one_of_the_others() {
    let fixture = LinksFixture::new(&[
        ("North.md", ""),
        ("Beds/Water plan.md", "[n](../North.md)"),
        ("Beds/Rows.md", "[[Beds/Water plan]]"),
        ("Outside.md", "[w](Beds/Water%20plan.md)"),
    ]);

    let note = fixture
        .links
        .rename_preview(
            Fixture::REPO,
            Fixture::path("Beds/Water plan.md"),
            Fixture::path("Plants/Far/Water plan.md"),
        )
        .await
        .unwrap();
    let folder = others(&fixture, "Beds", "Plants/Beds").await;

    // The moved note changes its own relative link, and is not counted for it.
    assert_eq!(note.notes, 3);
    assert_eq!(note.others, ["Beds/Rows.md", "Outside.md"]);
    assert_eq!(folder, ["Outside.md"]);
}

#[tokio::test]
async fn a_moved_page_and_a_moved_picture_keep_their_embeds() {
    let note = "![[Beds/Map.html]]\n![Gate](Beds/gate.png)\n[Map](Beds/Map.html)\n";
    let files = [
        ("A.md", note),
        ("Beds/Map.html", "x"),
        ("Beds/gate.png", "x"),
    ];

    let page = LinksFixture::new(&files);
    page.rename("Beds/Map.html", "Plans/Map.html")
        .await
        .unwrap();
    assert_eq!(
        page.text("A.md"),
        "![[Plans/Map.html]]\n![Gate](Beds/gate.png)\n[Map](Plans/Map.html)\n"
    );

    let picture = LinksFixture::new(&files);
    picture
        .rename("Beds/gate.png", "Plans/gate.png")
        .await
        .unwrap();
    assert_eq!(
        picture.text("A.md"),
        "![[Beds/Map.html]]\n![Gate](Plans/gate.png)\n[Map](Beds/Map.html)\n"
    );

    let folder = LinksFixture::new(&files);
    folder.rename("Beds", "Plants/Beds").await.unwrap();
    // The name in double brackets still finds the page, so it stays as it is written.
    assert_eq!(
        folder.text("A.md"),
        "![[Beds/Map.html]]\n![Gate](Plants/Beds/gate.png)\n[Map](Plants/Beds/Map.html)\n"
    );
    let (map, gate) = ("Plants/Beds/Map.html", "Plants/Beds/gate.png");
    assert_eq!(
        folder.targets("A.md").await,
        [map, gate, map].map(|path| Some(path.to_string()))
    );
}
