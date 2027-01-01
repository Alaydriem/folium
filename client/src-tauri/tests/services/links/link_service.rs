use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use common::request::SaveRequest;
use common::structs::{AppEvent, ChangeSource, RepoChanged};

use super::links_fixture::LinksFixture;
use crate::services::files::fixture::Fixture;

#[tokio::test]
async fn incoming_links_come_from_the_other_notes() {
    let fixture = LinksFixture::new(&[
        ("B.md", ""),
        ("A.md", "See [[B]]."),
        ("c/C.md", "[b](../B.md)"),
        ("D.md", "[[Else]]"),
    ]);

    let incoming = fixture.of("B.md").await.incoming;

    let from: Vec<&str> = incoming
        .iter()
        .map(|link| link.from_path.as_str())
        .collect();
    assert_eq!(from, ["A.md", "c/C.md"]);
}

#[tokio::test]
async fn a_save_is_seen_by_the_next_question() {
    let fixture = LinksFixture::new(&[("A.md", "x"), ("B.md", "")]);
    assert_eq!(fixture.outgoing("A.md").await, []);

    let document = fixture
        .base
        .files
        .open(Fixture::REPO, Fixture::path("A.md"))
        .await
        .unwrap();
    let request = SaveRequest {
        path: Fixture::path("A.md"),
        base_version: document.version,
        edits: vec![Fixture::edit(0, 1, "[[B]]")],
    };
    fixture
        .base
        .files
        .save(Fixture::REPO, request)
        .await
        .unwrap();

    assert_eq!(fixture.targets("A.md").await, [Some("B.md".to_string())]);
}

#[tokio::test]
async fn changes_from_other_programs_reach_the_index() {
    let fixture = LinksFixture::new(&[("A.md", "[[New]] [[x]]"), ("old/x.md", "")]);
    fixture.links.start().await;
    assert_eq!(fixture.targets("A.md").await[0], None);

    fixture.base.write("sub/New.md", b"");
    std::fs::remove_dir_all(fixture.base.on_disk("old")).unwrap();
    fixture
        .base
        .events
        .publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: Fixture::REPO.to_string(),
            paths: vec!["sub".into(), "sub/New.md".into(), "old".into()],
            source: ChangeSource::Outside,
        }));

    assert_eq!(
        fixture.targets("A.md").await,
        [Some("sub/New.md".to_string()), None]
    );
}

#[tokio::test]
async fn lost_events_build_the_index_again() {
    let fixture = LinksFixture::new(&[("A.md", "[[New]]")]);
    assert_eq!(fixture.targets("A.md").await, [None]);
    fixture.base.write("New.md", b"");

    // More events than the bus holds, and none of them names the new file.
    for _ in 0..1000 {
        fixture.base.events.publish(AppEvent::RepoRemoved {
            repo_id: "another".to_string(),
        });
    }

    assert_eq!(fixture.targets("A.md").await, [Some("New.md".to_string())]);
}

#[tokio::test]
async fn a_note_that_is_not_utf8_is_left_out() {
    let fixture = LinksFixture::new(&[("A.md", "[[Bad]]")]);
    fixture.base.write("Bad.md", b"[[A]] \xff");

    let links = tokio::time::timeout(Duration::from_secs(5), fixture.of("A.md"))
        .await
        .unwrap();

    assert_eq!(links.incoming, []);
    // The file is still there to link to.
    assert_eq!(links.outgoing[0].to_path.as_deref(), Some("Bad.md"));
}

#[tokio::test]
async fn append_adds_one_link_at_the_end() {
    let fixture = LinksFixture::new(&[("A.md", "one\r\ntwo"), ("sub/B.md", "")]);

    let document = fixture
        .links
        .append(
            Fixture::REPO,
            Fixture::path("A.md"),
            Fixture::path("sub/B.md"),
        )
        .await
        .unwrap();

    assert_eq!(document.text, "one\ntwo\n[[B]]\n");
    assert_eq!(fixture.text("A.md"), "one\r\ntwo\r\n[[B]]\r\n");
    assert_eq!(
        fixture.targets("A.md").await,
        [Some("sub/B.md".to_string())]
    );
}

#[tokio::test]
async fn append_refuses_a_note_that_ends_in_code() {
    let fixture = LinksFixture::new(&[("A.md", "```\ncode\n"), ("B.md", "")]);

    let appended = fixture
        .links
        .append(Fixture::REPO, Fixture::path("A.md"), Fixture::path("B.md"))
        .await;

    assert!(appended.is_err());
    assert_eq!(fixture.text("A.md"), "```\ncode\n");
}

#[tokio::test]
async fn coming_back_to_the_app_builds_the_index_again() {
    let fixture = LinksFixture::new(&[("A.md", "[[New]]")]);
    assert_eq!(fixture.targets("A.md").await, [None]);
    fixture.base.write("New.md", b"");

    fixture.base.events.publish(AppEvent::Resumed);

    assert_eq!(fixture.targets("A.md").await, [Some("New.md".to_string())]);
}

#[tokio::test]
async fn changes_that_could_not_be_taken_in_are_not_lost() {
    let fixture = LinksFixture::new(&[("A.md", "x")]);
    assert_eq!(fixture.targets("A.md").await, []);
    let root = fixture.base.root.clone();
    let away = fixture.base.dir.path().join("away");
    std::fs::rename(&root, &away).unwrap();
    std::fs::write(away.join("A.md"), "[[B]]").unwrap();
    fixture
        .base
        .events
        .publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: Fixture::REPO.to_string(),
            paths: vec!["A.md".into()],
            source: ChangeSource::Outside,
        }));
    let while_away = fixture
        .links
        .note_links(Fixture::REPO, Fixture::path("A.md"))
        .await;
    assert!(while_away.is_err());

    std::fs::rename(&away, &root).unwrap();

    assert_eq!(fixture.targets("A.md").await, [None]);
}

#[cfg(windows)]
#[tokio::test]
async fn a_change_during_the_build_is_not_lost() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = LinksFixture::new(&[("A.md", "x"), ("Held.md", "")]);
    // The build waits for this file for more than a second.
    let held = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(fixture.base.on_disk("Held.md"))
        .unwrap();
    fixture.links.start().await;
    tokio::time::sleep(Duration::from_millis(400)).await;
    fixture.base.write("A.md", b"[[Held]]");
    fixture
        .base
        .events
        .publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: Fixture::REPO.to_string(),
            paths: vec!["A.md".into()],
            source: ChangeSource::Outside,
        }));

    let targets = fixture.targets("A.md").await;

    drop(held);
    assert_eq!(targets, [Some("Held.md".to_string())]);
}

#[tokio::test]
async fn link_to_opens_the_file_that_was_just_added() {
    let fixture = LinksFixture::new(&[("B/One.md", ""), ("A/Two.md", "")]);
    let add = |note: &str, bytes: &[u8]| {
        fixture.links.add_attachment(
            Fixture::REPO,
            Fixture::path(note),
            "map.png".to_string(),
            STANDARD.encode(bytes),
        )
    };
    let link = |to: String| {
        fixture
            .links
            .link_to(Fixture::REPO, Fixture::path("B/One.md"), Fixture::path(&to))
    };

    let first = add("A/Two.md", b"first").await.unwrap();
    let alone = link(first.path).await.unwrap();
    let second = add("B/One.md", b"second").await.unwrap();
    let beside = link(second.path.clone()).await.unwrap();
    let opened = fixture
        .links
        .resolve(Fixture::REPO, beside, Fixture::path("B/One.md"))
        .await
        .unwrap();

    assert_eq!(alone, "[[map.png]]");
    assert_eq!(opened.path, Some(second.path));
    assert!(opened.choices.is_empty(), "{:?}", opened.choices);
}

#[tokio::test]
async fn link_to_refuses_a_name_that_no_link_can_hold() {
    let fixture = LinksFixture::new(&[("A.md", ""), ("b#1.png", "")]);

    let link = fixture
        .links
        .link_to(
            Fixture::REPO,
            Fixture::path("A.md"),
            Fixture::path("b#1.png"),
        )
        .await;

    assert!(link.is_err());
}

#[tokio::test]
async fn link_to_refuses_a_file_that_is_not_there() {
    let fixture = LinksFixture::new(&[("A.md", ""), ("b/map.png", "")]);

    let link = fixture
        .links
        .link_to(
            Fixture::REPO,
            Fixture::path("A.md"),
            Fixture::path("map.png"),
        )
        .await;

    assert!(link.is_err());
}

#[tokio::test]
async fn a_picture_in_a_hidden_folder_is_found_by_its_path() {
    let fixture = LinksFixture::new(&[
        ("README.md", "![a](.github/assets/bed.svg)"),
        ("docs/Plan.md", ""),
        (".github/assets/bed.svg", "<svg/>"),
        (".github/assets/two beds.PNG", "png"),
        (".github/page.html", "<p>page</p>"),
        (".github/note.md", "note"),
        (".folium/bed.png", "png"),
        ("docs/.local/seed.png", "png"),
        (".github/folder.png/note.txt", "a folder"),
    ]);
    // `RepoPath`, which the fixture takes, has no such name.
    let git = fixture.base.on_disk("x").with_file_name(".git");
    std::fs::create_dir_all(&git).unwrap();
    std::fs::write(git.join("bed.png"), "png").unwrap();

    for (raw, from, found) in [
        (
            "![a](.github/assets/bed.svg)",
            "README.md",
            Some(".github/assets/bed.svg"),
        ),
        (
            "[](<.github/assets/two beds.PNG>)",
            "README.md",
            Some(".github/assets/two beds.PNG"),
        ),
        (
            "![a](../.github/assets/bed.svg)",
            "docs/Plan.md",
            Some(".github/assets/bed.svg"),
        ),
        (
            "![a](.local/seed.png)",
            "docs/Plan.md",
            Some("docs/.local/seed.png"),
        ),
        ("![a](.github/assets/gone.svg)", "README.md", None),
        ("![a](.folium/bed.png)", "README.md", None),
        ("![a](.Folium/bed.png)", "README.md", None),
        ("![a](.git/bed.png)", "README.md", None),
        ("![a](.GIT/bed.png)", "README.md", None),
        ("![a](.github/../.git/bed.png)", "README.md", None),
        ("![a](.github/folder.png)", "README.md", None),
        ("![a](../bed.png)", "README.md", None),
        ("[a](.github/page.html)", "README.md", None),
        ("[a](.github/note.md)", "README.md", None),
        ("[[bed.svg]]", "README.md", None),
        ("[[.github/assets/bed.svg]]", "README.md", None),
    ] {
        let path = fixture.resolved(raw, from).await;
        assert_eq!(path.as_deref(), found, "{raw} from {from}");
    }
    // It is no file of the notebook, so the note has no link to it.
    assert_eq!(fixture.targets("README.md").await, [None]);
}
