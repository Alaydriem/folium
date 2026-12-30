use std::time::Instant;

use common::structs::EntryKind;
use folium_lib::services::artifacts::ArtifactListing;

use crate::services::files::fixture::Fixture;

#[test]
fn gives_every_page_with_its_title_or_file_name() {
    let fixture = Fixture::new();
    fixture.write("art/map.html", b"<head><title>The &amp; map</title></head>");
    fixture.write("art/plain.htm", b"<h1>no title</h1>");
    fixture.write("note.md", b"text");
    fixture.write("art/app.js", b"1");
    fixture.write(".hidden/page.html", b"<title>hidden</title>");
    fixture.write("art/.page.html", b"<title>hidden</title>");

    let items = ArtifactListing::of(&fixture.root).unwrap();

    let rows: Vec<(&str, &str)> = items
        .iter()
        .map(|item| (item.path.as_str(), item.name.as_str()))
        .collect();
    assert_eq!(
        rows,
        [
            ("art/app.js", "app.js"),
            ("art/map.html", "The & map"),
            ("art/plain.htm", "plain.htm")
        ]
    );
    assert!(items.iter().all(|item| item.modified_ms > 0));
}

#[test]
fn gives_pictures_and_pdf_files_with_their_kind() {
    let fixture = Fixture::new();
    fixture.write("art/map.html", b"<title>Map</title>");
    fixture.write("art/photo.JPG", b"jpg");
    fixture.write("papers/plan.pdf", b"<title>not a title</title>");
    fixture.write(".attachments/sketch.png", b"png");
    fixture.write("book/.attachments/scene.webp", b"webp");
    // Only pictures count in the attachments, and a hidden file never does.
    fixture.write(".attachments/page.html", b"x");
    fixture.write(".attachments/paper.pdf", b"x");
    fixture.write(".attachments/.hidden.png", b"x");
    fixture.write(".attachments/.more/inside.png", b"x");

    let items = ArtifactListing::of(&fixture.root).unwrap();

    let rows: Vec<(&str, &str, EntryKind)> = items
        .iter()
        .map(|item| (item.path.as_str(), item.name.as_str(), item.kind))
        .collect();
    assert_eq!(
        rows,
        [
            (".attachments/sketch.png", "sketch.png", EntryKind::Image),
            ("art/map.html", "Map", EntryKind::Artifact),
            ("art/photo.JPG", "photo.JPG", EntryKind::Image),
            (
                "book/.attachments/scene.webp",
                "scene.webp",
                EntryKind::Image
            ),
            ("papers/plan.pdf", "plan.pdf", EntryKind::Pdf),
        ]
    );
}

#[test]
fn gives_text_files_by_their_name_or_by_what_is_inside() {
    let fixture = Fixture::new();
    fixture.write("beds/water.py", b"import json\n");
    fixture.write("beds/seed order.txt", b"thyme\n");
    fixture.write("Makefile", b"water:\n");
    fixture.write("packed.xyz", b"thyme\0sage");
    fixture.write("box.zip", b"thyme");
    fixture.write(".attachments/water.py", b"x = 1");
    fixture.write(".attachments/Makefile", b"water:");

    let items = ArtifactListing::of(&fixture.root).unwrap();

    let rows: Vec<(&str, &str, EntryKind)> = items
        .iter()
        .map(|item| (item.path.as_str(), item.name.as_str(), item.kind))
        .collect();
    assert_eq!(
        rows,
        [
            ("Makefile", "Makefile", EntryKind::Text),
            ("beds/seed order.txt", "seed order.txt", EntryKind::Text),
            ("beds/water.py", "water.py", EntryKind::Text),
        ]
    );
}

#[test]
fn leaves_out_what_git_ignores() {
    let fixture = Fixture::new();
    git2::Repository::init(&fixture.root).unwrap();
    fixture.write(".gitignore", b"build/\ndraft.html\nsecret.png\n");
    fixture.write(".attachments/secret.png", b"x");
    fixture.write("build/page.html", b"x");
    fixture.write("draft.html", b"x");
    fixture.write("kept.html", b"x");

    let items = ArtifactListing::of(&fixture.root).unwrap();

    let paths: Vec<&str> = items.iter().map(|item| item.path.as_str()).collect();
    assert_eq!(paths, ["kept.html"]);
}

#[test]
fn lists_a_repo_of_7000_files_quickly() {
    let fixture = Fixture::new();
    for number in 0..7000 {
        let folder = number / 100;
        let name = match number % 35 {
            0 => "page.html",
            1 => "picture.png",
            _ => "note.md",
        };
        fixture.write(
            &format!("f{folder}/{number}-{name}"),
            b"<title>a page</title>",
        );
    }

    let started = Instant::now();
    let items = ArtifactListing::of(&fixture.root).unwrap();

    assert_eq!(items.len(), 400);
    assert!(started.elapsed().as_secs() < 5, "{:?}", started.elapsed());
}
