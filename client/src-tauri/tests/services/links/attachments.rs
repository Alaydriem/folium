use std::fs;

use common::structs::{AppEvent, ChangeSource, RepoChanged};

use super::links_fixture::LinksFixture;
use crate::services::files::fixture::Fixture;

const PICTURE: &[u8] = b"\x89PNG one";
const OTHER: &[u8] = b"\x89PNG two";

impl LinksFixture {
    async fn attach(&self, note: &str, name: &str, bytes: &[u8]) -> (String, String) {
        use base64::Engine;

        let data = base64::engine::general_purpose::STANDARD.encode(bytes);
        let attachment = self
            .links
            .add_attachment(Fixture::REPO, Fixture::path(note), name.to_string(), data)
            .await
            .unwrap();
        (attachment.path, attachment.insert)
    }

    async fn moves(&self, from: &str, to: &str) {
        self.links
            .rename(
                Fixture::REPO,
                Fixture::path(from),
                Fixture::path(to),
                Vec::new(),
            )
            .await
            .unwrap();
    }

    async fn trash(&self, path: &str) -> String {
        let item = self.links.delete(Fixture::REPO, Fixture::path(path)).await;
        item.unwrap().id
    }

    async fn restore(&self, id: &str) -> String {
        self.base.trash.restore(Fixture::REPO, id).await.unwrap()
    }

    // Every file of the repo with its bytes.
    fn all(&self) -> Vec<(String, Vec<u8>)> {
        let names = self.base.names().into_iter();
        names
            .map(|name| {
                let bytes = self.base.read(&name);
                (name, bytes)
            })
            .collect()
    }

    fn there(&self, path: &str) -> bool {
        self.base.on_disk(path).exists()
    }
}

// A note with a picture and a second note that links to the picture and to the note.
fn with_picture() -> LinksFixture {
    let fixture = LinksFixture::new(&[
        (
            "Books/Note.md",
            "\u{feff}![[picture.png]]\r\n![p](.attachments/Note.md/picture.png)\r\n",
        ),
        ("Books/Other.md", "[[Note]] ![[Note.md/picture.png]]"),
    ]);
    fixture
        .base
        .write("Books/.attachments/Note.md/picture.png", PICTURE);
    fixture
}

#[tokio::test]
async fn an_attachment_is_saved_beside_its_note() {
    let fixture = LinksFixture::new(&[("Top.md", ""), ("Books/Note.md", ""), ("a/b/c/N.md", "")]);

    let top = fixture.attach("Top.md", "picture.png", PICTURE).await;
    let folder = fixture.attach("Books/Note.md", "map.png", PICTURE).await;
    let deep = fixture.attach("a/b/c/N.md", "sky.png", PICTURE).await;

    assert_eq!(top.0, ".attachments/Top.md/picture.png");
    assert_eq!(top.1, "![picture](.attachments/Top.md/picture.png)");
    assert_eq!(folder.0, "Books/.attachments/Note.md/map.png");
    assert_eq!(deep.0, "a/b/c/.attachments/N.md/sky.png");
    assert_eq!(fixture.base.read(&deep.0), PICTURE);
}

// Each note has one link, and this is where it leads.
async fn shows(fixture: &LinksFixture, note: &str, picture: &str, bytes: &[u8]) {
    assert_eq!(
        fixture.targets(note).await,
        [Some(picture.to_string())],
        "{note}"
    );
    assert_eq!(fixture.base.read(picture), bytes, "{note}");
}

// Puts the text of the links in a note, as the save after a paste does.
fn write(fixture: &LinksFixture, note: &str, text: &str) {
    fixture.base.write(note, text.as_bytes());
    fixture
        .base
        .events
        .publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: Fixture::REPO.to_string(),
            paths: vec![note.into()],
            source: ChangeSource::Action,
        }));
}

#[tokio::test]
async fn an_added_attachment_or_page_gets_a_link_that_starts_at_the_note() {
    let fixture = LinksFixture::new(&[("Beds/Note.md", "")]);

    let picture = fixture.attach("Beds/Note.md", "image.png", PICTURE).await;
    let file = fixture.attach("Beds/Note.md", "list.pdf", OTHER).await;
    let page = fixture
        .attach("Beds/Note.md", "Clock.html", b"<p>clock</p>")
        .await;

    assert_eq!(picture.1, "![image](.attachments/Note.md/image.png)");
    assert_eq!(file.1, "[list.pdf](.attachments/Note.md/list.pdf)");
    assert_eq!(page.0, "Beds/Clock.html");
    assert_eq!(page.1, "![Clock](Clock.html)");
    write(
        &fixture,
        "Beds/Note.md",
        &[picture.1, file.1, page.1].join("\n"),
    );
    assert_eq!(
        fixture.targets("Beds/Note.md").await,
        [picture.0, file.0, page.0].map(Some)
    );
}

#[tokio::test]
async fn an_attachment_address_is_encoded_and_stays_so_after_a_rename() {
    let fixture = LinksFixture::new(&[("My (old) #1 note.md", "")]);
    let names = ["Photo (1).png", "100% & more;.png", "a`b`.png"];
    let mut links = Vec::new();
    for name in names {
        links.push(fixture.attach("My (old) #1 note.md", name, PICTURE).await);
    }
    assert_eq!(
        links[0].1,
        "![Photo (1)](.attachments/My%20%28old%29%20%231%20note.md/Photo%20%281%29.png)"
    );
    let text: Vec<String> = links.iter().map(|link| link.1.clone()).collect();
    write(&fixture, "My (old) #1 note.md", &text.join("\n"));
    let paths: Vec<Option<String>> = links.iter().map(|link| Some(link.0.clone())).collect();
    assert_eq!(fixture.targets("My (old) #1 note.md").await, paths);

    fixture.moves("My (old) #1 note.md", "New (2).md").await;

    let moved: Vec<Option<String>> = names
        .iter()
        .map(|name| Some(format!(".attachments/New (2).md/{name}")))
        .collect();
    assert_eq!(fixture.targets("New (2).md").await, moved);
    assert!(
        fixture
            .text("New (2).md")
            .starts_with("![Photo (1)](.attachments/New%20%282%29.md/Photo%20%281%29.png)\n"),
        "{}",
        fixture.text("New (2).md")
    );
}

#[tokio::test]
async fn two_notes_keep_their_own_attachments_of_one_name() {
    let fixture = LinksFixture::new(&[("B/Zeta.md", ""), ("B/Alpha.md", "")]);

    let zeta = fixture.attach("B/Zeta.md", "image.png", PICTURE).await;
    write(&fixture, "B/Zeta.md", &zeta.1);
    let alpha = fixture.attach("B/Alpha.md", "image.png", OTHER).await;
    write(&fixture, "B/Alpha.md", &alpha.1);
    let again = fixture.attach("B/Alpha.md", "image.png", OTHER).await;

    assert_eq!(alpha, again);
    assert_eq!(zeta.0, "B/.attachments/Zeta.md/image.png");
    assert_eq!(alpha.0, "B/.attachments/Alpha.md/image.png");
    shows(&fixture, "B/Zeta.md", &zeta.0, PICTURE).await;
    shows(&fixture, "B/Alpha.md", &alpha.0, OTHER).await;

    let before = fixture.all();
    let steps = [
        (
            "B/Alpha.md",
            "B/Beta.md",
            "B/.attachments/Beta.md/image.png",
        ),
        (
            "B/Beta.md",
            "Far/Beta.md",
            "Far/.attachments/Beta.md/image.png",
        ),
    ];
    for (from, to, picture) in steps {
        fixture.moves(from, to).await;
        shows(&fixture, to, picture, OTHER).await;
        shows(&fixture, "B/Zeta.md", &zeta.0, PICTURE).await;
    }
    fixture.moves("B/Zeta.md", "Z.md").await;
    shows(&fixture, "Z.md", ".attachments/Z.md/image.png", PICTURE).await;
    shows(
        &fixture,
        "Far/Beta.md",
        "Far/.attachments/Beta.md/image.png",
        OTHER,
    )
    .await;

    // Each step back is what Undo does.
    fixture.moves("Z.md", "B/Zeta.md").await;
    fixture.moves("Far/Beta.md", "B/Beta.md").await;
    fixture.moves("B/Beta.md", "B/Alpha.md").await;
    assert_eq!(fixture.all(), before);

    let copy = fixture
        .base
        .files
        .duplicate(Fixture::REPO, Fixture::path("B/Zeta.md"))
        .await
        .unwrap();
    shows(&fixture, &copy, &zeta.0, PICTURE).await;
}

#[tokio::test]
async fn a_new_attachment_leaves_an_old_link_of_its_name_alone() {
    // The link, and the file that it shows before and after.
    let cases = [
        ("[[image.png]]", "Books/.attachments/image.png"),
        ("![[IMAGE.png|old]]", "Books/.attachments/image.png"),
        // A long link that a file of another note of the same name would answer too.
        (
            "[[Top.md/image.png]]",
            "Books/.attachments/Top.md/image.png",
        ),
        // A relative address that is found from the top of the repo.
        (
            "![p](.attachments/Top.md/image.png)",
            ".attachments/Top.md/image.png",
        ),
    ];
    for (link, old) in cases {
        let note = "Books/Old.md";
        let fixture = LinksFixture::new(&[(note, link), ("A/Top.md", ""), ("Books/Top.md", "")]);
        fixture.base.write(old, PICTURE);
        shows(&fixture, note, old, PICTURE).await;
        // The new file would be at the path that the old address names from the old note.
        let added = if link.starts_with("![p]") {
            "Books/Top.md"
        } else {
            "A/Top.md"
        };

        let top = fixture.attach(added, "image.png", OTHER).await;

        assert!(top.0.ends_with("/image 2.png"), "{link}: {}", top.0);
        fixture.links.index().refresh();
        shows(&fixture, note, old, PICTURE).await;
    }
}

// A link that waits for a file gets it, also one that names it alone.
#[tokio::test]
async fn an_attachment_takes_the_name_that_no_file_has_yet() {
    let fixture = LinksFixture::new(&[("A.md", "[[image.png]]"), ("B/N.md", "")]);

    let added = fixture.attach("B/N.md", "image.png", PICTURE).await;

    assert_eq!(added.0, "B/.attachments/N.md/image.png");
}

#[tokio::test]
async fn a_page_added_to_a_note_leaves_an_old_link_of_its_name_alone() {
    let fixture = LinksFixture::new(&[("B/Old.md", "[[Clock.html]]"), ("B/New.md", "")]);
    fixture.base.write("Far/Clock.html", b"old");

    let page = fixture.attach("B/New.md", "Clock.html", b"new").await;

    assert_eq!(page.1, "![Clock 2](Clock%202.html)");
    fixture.links.index().refresh();
    shows(&fixture, "B/Old.md", "Far/Clock.html", b"old").await;
}

#[tokio::test]
async fn a_note_that_cannot_be_read_keeps_attachment_names_apart() {
    let fixture = LinksFixture::new(&[("A.md", ""), ("B/N.md", "")]);
    fixture
        .base
        .write("Odd.md", &[0xff, 0x00, 0xfe, 0x00, 0x81]);
    fixture.base.write(".attachments/image.png", PICTURE);

    let added = fixture.attach("B/N.md", "image.png", OTHER).await;

    assert_eq!(added.0, "B/.attachments/N.md/image 2.png");
}

#[tokio::test]
async fn equal_names_from_another_device_lead_each_note_to_its_own_file() {
    let fixture = LinksFixture::new(&[
        ("B/Alpha.md", "[[image.png]]"),
        ("B/Zeta.md", "[[image.png]]"),
    ]);
    fixture
        .base
        .write("B/.attachments/Alpha.md/image.png", OTHER);
    fixture
        .base
        .write("B/.attachments/Zeta.md/image.png", PICTURE);

    shows(
        &fixture,
        "B/Alpha.md",
        "B/.attachments/Alpha.md/image.png",
        OTHER,
    )
    .await;
    shows(
        &fixture,
        "B/Zeta.md",
        "B/.attachments/Zeta.md/image.png",
        PICTURE,
    )
    .await;

    fixture.moves("B/Alpha.md", "B/Beta.md").await;

    shows(
        &fixture,
        "B/Beta.md",
        "B/.attachments/Beta.md/image.png",
        OTHER,
    )
    .await;
    shows(
        &fixture,
        "B/Zeta.md",
        "B/.attachments/Zeta.md/image.png",
        PICTURE,
    )
    .await;
}

#[tokio::test]
async fn rename_and_move_take_the_attachments_along_and_undo_gives_the_same_bytes() {
    let cases = [
        "Books/New.md",
        "Other/Place/Note.md",
        "Note.md",
        #[cfg(windows)]
        "Books/note.md",
    ];
    for to in cases {
        let fixture = with_picture();
        let before = fixture.all();

        let preview = fixture
            .links
            .rename_preview(
                Fixture::REPO,
                Fixture::path("Books/Note.md"),
                Fixture::path(to),
            )
            .await
            .unwrap();
        fixture.moves("Books/Note.md", to).await;

        let (folder, name) = to.rsplit_once('/').map_or(("", to), |(f, n)| (f, n));
        let slash = if folder.is_empty() { "" } else { "/" };
        let picture = format!("{folder}{slash}.attachments/{name}/picture.png");
        assert!(fixture.base.names().contains(&picture), "{to}");
        assert!(
            !fixture
                .base
                .names()
                .contains(&"Books/.attachments/Note.md/picture.png".into())
        );
        assert_eq!(
            fixture.targets(to).await,
            vec![Some(picture.clone()); 2],
            "{to}"
        );
        assert_eq!(
            fixture.targets("Books/Other.md").await,
            [Some(to.to_string()), Some(picture)],
            "{to}"
        );
        // A move keeps every name, so only a new name changes link texts.
        if to == "Books/New.md" {
            assert_eq!((preview.notes, preview.links), (2, 3));
        }

        fixture.moves(to, "Books/Note.md").await;

        assert_eq!(fixture.all(), before, "{to}");
        assert!(!fixture.there("Other/Place/.attachments"), "{to}");
        assert!(!fixture.there(".attachments"), "{to}");
    }
}

// A note that is held is found out only after the note and its attachments have moved.
#[cfg(windows)]
#[tokio::test]
async fn a_rename_that_fails_puts_the_attachments_back() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = with_picture();
    let before = fixture.all();
    // Others may read the file, but not replace it.
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(fixture.base.on_disk("Books/Other.md"))
        .unwrap();

    let done = fixture
        .links
        .rename(
            Fixture::REPO,
            Fixture::path("Books/Note.md"),
            Fixture::path("Far/New.md"),
            Vec::new(),
        )
        .await;

    drop(held);
    assert!(done.is_err());
    assert_eq!(fixture.all(), before);
    assert!(!fixture.there("Far/.attachments"));
}

#[tokio::test]
async fn a_rename_cut_off_before_the_attachments_is_finished_at_start() {
    let fixture = with_picture();
    let rewriter = fixture.links.rewriter();
    let plan = rewriter
        .plan(
            Fixture::REPO,
            Fixture::path("Books/Note.md"),
            Fixture::path("Books/New.md"),
        )
        .await
        .unwrap();
    rewriter.record(&plan).unwrap();
    fs::rename(
        fixture.base.on_disk("Books/Note.md"),
        fixture.base.on_disk("Books/New.md"),
    )
    .unwrap();

    fixture.links.start().await;

    let picture = "Books/.attachments/New.md/picture.png";
    assert_eq!(fixture.base.read(picture), PICTURE);
    assert!(!fixture.there("Books/.attachments/Note.md"));
    assert_eq!(
        fixture.targets("Books/New.md").await,
        vec![Some(picture.to_string()); 2]
    );
}

#[tokio::test]
async fn a_folder_that_is_there_already_loses_no_file() {
    let fixture = with_picture();
    fixture
        .base
        .write("Books/.attachments/New.md/picture.png", OTHER);
    // A bare name would go to either of the two.
    fixture.base.write(
        "Books/Note.md",
        b"![[Note.md/picture.png]] ![p](.attachments/Note.md/picture.png)",
    );

    fixture.moves("Books/Note.md", "Books/New.md").await;

    assert_eq!(
        fixture.base.read("Books/.attachments/New.md/picture.png"),
        OTHER
    );
    let beside = "Books/.attachments/New.md/picture 2.png";
    assert_eq!(fixture.base.read(beside), PICTURE);
    assert!(!fixture.there("Books/.attachments/Note.md"));
    assert_eq!(
        fixture.targets("Books/New.md").await,
        vec![Some(beside.to_string()); 2]
    );
}

#[tokio::test]
async fn a_file_that_another_writer_adds_during_the_rename_stays() {
    for merge in [false, true] {
        let fixture = with_picture();
        if merge {
            fixture.base.write("Books/.attachments/New.md/x.png", OTHER);
        }
        let rewriter = fixture.links.rewriter();
        let plan = rewriter
            .plan(
                Fixture::REPO,
                Fixture::path("Books/Note.md"),
                Fixture::path("Books/New.md"),
            )
            .await
            .unwrap();
        fixture
            .base
            .write("Books/.attachments/Note.md/late.png", OTHER);

        rewriter.apply(plan, &[]).await.unwrap();

        let kept = if merge { "Note.md" } else { "New.md" };
        assert_eq!(
            fixture
                .base
                .read(&format!("Books/.attachments/{kept}/late.png")),
            OTHER
        );
        assert_eq!(
            fixture.base.read("Books/.attachments/New.md/picture.png"),
            PICTURE
        );
    }
}

#[tokio::test]
async fn delete_and_restore_take_the_attachments_along() {
    let fixture = LinksFixture::new(&[
        ("B/Note.md", "![[a.png]] ![[b.png]]"),
        ("B/O.md", "[[b.png]]"),
    ]);
    fixture.base.write("B/.attachments/Note.md/a.png", PICTURE);
    fixture.base.write("B/.attachments/Note.md/b.png", OTHER);
    let before = fixture.all();

    let id = fixture.trash("B/Note.md").await;

    assert!(!fixture.there("B/.attachments/Note.md/a.png"));
    assert_eq!(fixture.base.read("B/.attachments/Note.md/b.png"), OTHER);

    assert_eq!(fixture.restore(&id).await, "B/Note.md");

    assert_eq!(fixture.all(), before);
}

const LINKS: &str = "![[a.png]] ![p](.attachments/Note.md/a.png) [[Note.md/a.png]]";

// A note with all link forms, deleted, and a new note that takes its name.
async fn deleted_and_replaced() -> (LinksFixture, String) {
    let fixture = LinksFixture::new(&[("B/Note.md", LINKS)]);
    fixture.base.write("B/.attachments/Note.md/a.png", PICTURE);
    let id = fixture.trash("B/Note.md").await;
    assert!(!fixture.there("B/.attachments"));
    fixture.base.write("B/Note.md", b"![[a.png]]");
    (fixture, id)
}

#[tokio::test]
async fn a_note_restored_under_another_name_finds_its_files_where_they_were() {
    let (fixture, id) = deleted_and_replaced().await;

    assert_eq!(fixture.restore(&id).await, "B/Note 2.md");

    let picture = "B/.attachments/Note.md/a.png";
    assert_eq!(fixture.base.read(picture), PICTURE);
    assert_eq!(
        fixture.targets("B/Note 2.md").await,
        vec![Some(picture.to_string()); 3]
    );
}

// The new note has a file of the same name by now. The restored links to its own folder follow
// its files.
#[tokio::test]
async fn a_restore_does_not_replace_a_file_of_the_new_note() {
    let (fixture, id) = deleted_and_replaced().await;
    fixture.base.write("B/.attachments/Note.md/a.png", OTHER);

    assert_eq!(fixture.restore(&id).await, "B/Note 2.md");

    let (new, old) = (
        "B/.attachments/Note.md/a.png",
        "B/.attachments/Note 2.md/a.png",
    );
    assert_eq!(fixture.base.read(new), OTHER);
    assert_eq!(fixture.base.read(old), PICTURE);
    shows(&fixture, "B/Note.md", new, OTHER).await;
    assert_eq!(
        fixture.text("B/Note 2.md"),
        "![[a.png]] ![p](.attachments/Note%202.md/a.png) [[Note 2.md/a.png]]"
    );
    assert_eq!(
        fixture.targets("B/Note 2.md").await,
        vec![Some(old.to_string()); 3]
    );
}

#[tokio::test]
async fn a_restored_note_follows_a_file_that_got_a_number() {
    let fixture = LinksFixture::new(&[("B/Note.md", LINKS)]);
    fixture.base.write("B/.attachments/Note.md/a.png", PICTURE);
    let id = fixture.trash("B/Note.md").await;
    fixture.base.write("B/.attachments/Note.md/a.png", OTHER);

    assert_eq!(fixture.restore(&id).await, "B/Note.md");

    let restored = "B/.attachments/Note.md/a 2.png";
    assert_eq!(fixture.base.read(restored), PICTURE);
    assert_eq!(
        fixture.text("B/Note.md"),
        "![[a 2.png]] ![p](.attachments/Note.md/a%202.png) [[Note.md/a 2.png]]"
    );
    assert_eq!(
        fixture.targets("B/Note.md").await,
        vec![Some(restored.to_string()); 3]
    );
}

// Only the addresses change: the byte order mark, each line end, the other links and the other
// text stay.
#[tokio::test]
async fn a_restore_changes_nothing_but_the_addresses_of_the_moved_files() {
    let note = "B/My (old) note.md";
    let text = |folder: &str, angled: &str, wiki: &str| {
        format!(
            "\u{feff}# \u{1f331} Beds\r\n\r\n![p](.attachments/{folder}/Photo%20%281%29%20&%20b.png#top) \
             [[{wiki}/Photo (1) & b.png|one]]\r\n![q](<.attachments/{angled}/Photo (1) & b.png>)\r\n\
             [kept](.attachments/shared.png) [[shared.png]] <img src=x.png>\r\nlast"
        )
    };
    let old = text(
        "My%20%28old%29%20note.md",
        "My (old) note.md",
        "My (old) note.md",
    );
    let fixture = LinksFixture::new(&[(note, &old)]);
    let picture = "B/.attachments/My (old) note.md/Photo (1) & b.png";
    fixture.base.write(picture, PICTURE);
    fixture.base.write("B/.attachments/shared.png", OTHER);
    let id = fixture.trash(note).await;
    fixture.base.write(note, b"new");
    fixture.base.write(picture, OTHER);

    assert_eq!(fixture.restore(&id).await, "B/My (old) note 2.md");

    assert_eq!(
        fixture.text("B/My (old) note 2.md"),
        text(
            "My%20%28old%29%20note%202.md",
            "My (old) note 2.md",
            "My (old) note 2.md"
        )
    );
}

#[tokio::test]
async fn a_restored_note_that_is_not_text_stays_as_it_is() {
    let bytes: &[u8] = b"\xff![p](.attachments/Note.md/a.png)";
    let fixture = LinksFixture::new(&[]);
    fixture.base.write("B/Note.md", bytes);
    fixture.base.write("B/.attachments/Note.md/a.png", PICTURE);
    let item = fixture
        .base
        .trash
        .add_with(
            Fixture::REPO,
            Fixture::path("B/Note.md"),
            vec![Fixture::path("B/.attachments/Note.md/a.png")],
        )
        .await
        .unwrap();
    fixture.base.write("B/.attachments/Note.md/a.png", OTHER);

    assert_eq!(fixture.restore(&item.id).await, "B/Note.md");

    assert_eq!(fixture.base.read("B/Note.md"), bytes);
    assert_eq!(fixture.base.read("B/.attachments/Note.md/a 2.png"), PICTURE);
}

#[cfg(windows)]
#[tokio::test]
async fn a_link_has_the_spelling_of_the_file_on_the_disk() {
    let fixture = LinksFixture::new(&[("Note.md", "")]);
    fixture.attach("Note.md", "image.png", PICTURE).await;

    let again = fixture.attach("Note.md", "Image.PNG", PICTURE).await;

    assert_eq!(again.0, ".attachments/Note.md/image.png");
    assert_eq!(again.1, "![image](.attachments/Note.md/image.png)");
}

#[tokio::test]
async fn delete_keeps_a_file_that_the_text_of_another_note_names() {
    let other = [
        "![x][r]\n\n[r]: .attachments/Note.md/ref.png",
        "<img src=\".attachments/Note.md/tag.png\">",
        "<img src='.attachments/Note.md/my%20caf%C3%A9.png'>",
        "[r]: <.attachments/note.md/UPPER.PNG>",
        "<img src=\"x/a&amp;b.png\">",
    ]
    .join("\n\n");
    let fixture = LinksFixture::new(&[("Note.md", ""), ("Other.md", &other)]);
    let kept = [
        "ref.png",
        "tag.png",
        "my caf\u{e9}.png",
        "upper.png",
        "a&b.png",
    ];
    for name in kept.iter().chain(&["free.png"]) {
        fixture
            .base
            .write(&format!(".attachments/Note.md/{name}"), PICTURE);
    }

    fixture.trash("Note.md").await;

    for name in kept {
        assert!(
            fixture.there(&format!(".attachments/Note.md/{name}")),
            "{name}"
        );
    }
    assert!(!fixture.there(".attachments/Note.md/free.png"));
}

// Deletes a note that has these files, and gives the ones that stayed.
async fn stayed(other: (&str, &str), files: &[&str]) -> Vec<String> {
    let fixture = LinksFixture::new(&[("Note.md", "")]);
    fixture.base.write(other.0, other.1.as_bytes());
    for name in files {
        let path = format!(".attachments/Note.md/{name}");
        fixture.base.write(&path, PICTURE);
    }

    fixture.trash("Note.md").await;

    let there = |name: &&&str| fixture.there(&format!(".attachments/Note.md/{name}"));
    files
        .iter()
        .filter(there)
        .map(|name| name.to_string())
        .collect()
}

#[tokio::test]
async fn delete_keeps_a_file_that_is_named_with_an_entity() {
    let text = "<img src=\"caf&eacute;.png\">\n\n[r]: a&nbsp;b.png\n\n<img src=c&lowbar;d.png>";
    let files = ["caf\u{e9}.png", "a\u{a0}b.png", "c_d.png", "free.png"];

    let kept = stayed(("Other.md", text), &files).await;

    assert_eq!(kept, files[..3]);
}

#[tokio::test]
async fn delete_keeps_a_file_that_a_page_of_the_repo_names() {
    for page in ["site/page.html", "Old.HTM"] {
        let text = "<img src=\"../.attachments/Note.md/a.png\">";

        let kept = stayed((page, text), &["a.png", "free.png"]).await;

        assert_eq!(kept, ["a.png"], "{page}");
    }
}

#[cfg(windows)]
#[tokio::test]
async fn a_rename_that_moves_no_attachment_leaves_no_folder() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = with_picture();
    let before = fixture.all();
    // A folder with an open file cannot be renamed.
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(
            fixture
                .base
                .on_disk("Books/.attachments/Note.md/picture.png"),
        )
        .unwrap();

    let done = fixture
        .links
        .rename(
            Fixture::REPO,
            Fixture::path("Books/Note.md"),
            Fixture::path("Far/New.md"),
            Vec::new(),
        )
        .await;

    drop(held);
    assert!(done.is_err());
    assert_eq!(fixture.all(), before);
    assert!(!fixture.there("Far/.attachments"));
}

#[tokio::test]
async fn delete_of_the_last_attachment_removes_the_folder_of_the_note() {
    let fixture = LinksFixture::new(&[("B/Note.md", "")]);
    fixture.base.write("B/.attachments/Note.md/a.png", PICTURE);
    fixture.base.write("B/.attachments/old.png", PICTURE);

    fixture.trash("B/.attachments/Note.md/a.png").await;

    assert!(!fixture.there("B/.attachments/Note.md"));
    assert!(fixture.there("B/.attachments/old.png"));
}

#[tokio::test]
async fn attachments_of_the_top_folder_do_not_move() {
    let fixture = LinksFixture::new(&[("Books/Terah/Note.md", "![[old.png]]")]);
    fixture.base.write("Books/.attachments/old.png", PICTURE);

    fixture.moves("Books/Terah/Note.md", "Far/New.md").await;
    fixture.trash("Far/New.md").await;

    assert_eq!(fixture.base.names(), ["Books/.attachments/old.png"]);
}

#[tokio::test]
async fn a_copy_of_a_note_links_to_the_same_attachments() {
    let fixture = with_picture();

    let copy = fixture
        .base
        .files
        .duplicate(Fixture::REPO, Fixture::path("Books/Note.md"))
        .await
        .unwrap();

    let picture = "Books/.attachments/Note.md/picture.png";
    assert_eq!(
        fixture.targets(&copy).await,
        vec![Some(picture.to_string()); 2]
    );
    assert_eq!(
        fixture
            .base
            .names()
            .iter()
            .filter(|name| name.ends_with(".png"))
            .count(),
        1
    );
}

// A picture that is a link to its own file has two addresses, one inside the other.
const LINKED: &str = "[![p](.attachments/Note.md/a.png)](.attachments/Note.md/a.png)";

#[tokio::test]
async fn a_restored_picture_inside_a_link_follows_its_file() {
    let fixture = LinksFixture::new(&[("B/Note.md", LINKED)]);
    fixture.base.write("B/.attachments/Note.md/a.png", PICTURE);
    let id = fixture.trash("B/Note.md").await;
    fixture.base.write("B/.attachments/Note.md/a.png", OTHER);

    assert_eq!(fixture.restore(&id).await, "B/Note.md");

    assert_eq!(
        fixture.text("B/Note.md"),
        "[![p](.attachments/Note.md/a%202.png)](.attachments/Note.md/a%202.png)"
    );
}

#[tokio::test]
async fn a_picture_inside_a_link_follows_a_rename_and_a_move_of_the_note() {
    let fixture = LinksFixture::new(&[("B/Note.md", LINKED)]);
    fixture.base.write("B/.attachments/Note.md/a.png", PICTURE);

    fixture.moves("B/Note.md", "Far/New.md").await;

    assert_eq!(
        fixture.text("Far/New.md"),
        "[![p](.attachments/New.md/a.png)](.attachments/New.md/a.png)"
    );
    fixture.moves("Far/New.md", "B/Note.md").await;
    assert_eq!(fixture.text("B/Note.md"), LINKED);
}

#[tokio::test]
async fn a_picture_inside_a_link_follows_a_rename_of_the_picture() {
    let fixture = LinksFixture::new(&[("B/Note.md", LINKED)]);
    fixture.base.write("B/.attachments/Note.md/a.png", PICTURE);

    fixture
        .moves(
            "B/.attachments/Note.md/a.png",
            "B/.attachments/Note.md/long bed.png",
        )
        .await;

    assert_eq!(
        fixture.text("B/Note.md"),
        "[![p](.attachments/Note.md/long%20bed.png)](.attachments/Note.md/long%20bed.png)"
    );
}

// Two notes that each have their own picture and file of one name, as two pastes leave them.
async fn two_with_one_name() -> LinksFixture {
    let fixture = LinksFixture::new(&[("Beds/A.md", ""), ("Beds/B.md", "")]);
    for (note, bytes) in [("Beds/A.md", PICTURE), ("Beds/B.md", OTHER)] {
        let picture = fixture.attach(note, "image.png", bytes).await;
        let list = fixture.attach(note, "list.pdf", bytes).await;
        write(&fixture, note, &format!("{}\n{}", picture.1, list.1));
    }
    fixture
}

#[tokio::test]
async fn delete_takes_the_attachments_that_only_share_a_name_with_others() {
    let fixture = two_with_one_name().await;
    let before = fixture.all();

    let id = fixture.trash("Beds/A.md").await;

    assert!(
        !fixture.there("Beds/.attachments/A.md"),
        "{:?}",
        fixture.base.names()
    );
    assert_eq!(fixture.base.read("Beds/.attachments/B.md/image.png"), OTHER);
    assert_eq!(fixture.base.read("Beds/.attachments/B.md/list.pdf"), OTHER);

    assert_eq!(fixture.restore(&id).await, "Beds/A.md");
    assert_eq!(fixture.all(), before);
}

#[tokio::test]
async fn delete_keeps_an_attachment_that_a_third_note_uses_in_any_form() {
    let address = "Beds/.attachments/A.md/image.png";
    let cases = [
        ("Beds/C.md", "![p](.attachments/A.md/image.png)"),
        ("C.md", "[see](Beds/.attachments/A.md/image.png)"),
        ("Beds/C.md", "![[image.png]]"),
        ("Beds/C.md", "<img src=\".attachments/A.md/image.png\">"),
        ("Beds/C.md", "![p][r]\n\n[r]: .attachments/A.md/image.png"),
        ("Beds/C.md", "`.attachments/A.md/image.png`"),
        // A link to the other picture, beside a form that no link is read from.
        (
            "Beds/C.md",
            "![p](.attachments/B.md/image.png) <img src=\".attachments/A.md/image.png\">",
        ),
        // A label that says more than the name of its file.
        ("Beds/C.md", "[not image.png](.attachments/B.md/image.png)"),
    ];
    for (note, text) in cases {
        let fixture = two_with_one_name().await;
        write(&fixture, note, text);

        fixture.trash("Beds/A.md").await;

        assert!(fixture.there(address), "{text}");
        assert!(!fixture.there("Beds/.attachments/A.md/list.pdf"), "{text}");
    }
}

// Another program saved a note that uses the picture, and the index has not heard of it.
#[tokio::test]
async fn delete_keeps_an_attachment_that_a_note_uses_before_the_index_knows_it() {
    let fixture = two_with_one_name().await;
    write(&fixture, "Beds/C.md", "soil");
    fixture.targets("Beds/C.md").await;
    fixture
        .base
        .write("Beds/C.md", b"![p](.attachments/A.md/image.png)");

    fixture.trash("Beds/A.md").await;

    assert!(fixture.there("Beds/.attachments/A.md/image.png"));
    assert!(!fixture.there("Beds/.attachments/A.md/list.pdf"));
}
