use common::errors::SyncError;
use common::structs::sync::backend::PushResult;
use common::traits::SyncBackend;

use super::sandbox::Sandbox;

struct Pair;

impl Pair {
    // A name like `note (from Phone, 2026-12-25 17.18).md`.
    fn copy_of(names: &[String], stem: &str, device: &str, extension: &str) -> String {
        let start = format!("{stem} (from {device}, ");
        let found: Vec<&String> = names
            .iter()
            .filter(|n| n.starts_with(&start) && n.ends_with(extension))
            .collect();
        assert_eq!(found.len(), 1, "{names:?}");
        let stamp = &found[0][start.len()..found[0].len() - extension.len() - 1];
        assert_eq!(stamp.len(), 16, "{stamp}");
        assert_eq!(&stamp[10..11], " ");
        assert_eq!(&stamp[13..14], ".");
        found[0].clone()
    }
}

#[test]
fn different_files_reach_both_devices() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("start.md", b"start\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    pc.write("from-pc.md", "pc\n");
    phone.write("Folder/from-phone.md", "phone\n");
    pc.sync();
    phone.sync();
    pc.sync();

    assert_eq!(pc.text("Folder/from-phone.md").trim_end(), "phone");
    assert_eq!(phone.text("from-pc.md").trim_end(), "pc");
    assert_eq!(pc.status(), "");
    assert_eq!(phone.status(), "");
    assert!(
        pc.git(&["log", "-5", "--format=%B"])
            .contains("Folium-Device: Phone")
    );
    assert!(
        pc.git(&["log", "-5", "--format=%s"])
            .contains("Update 1 file from PC")
    );
}

#[test]
fn the_same_line_keeps_mine_and_writes_theirs_beside_it() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("Notes/note.md", b"one\ntwo\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("Notes/note.md", "one\nfrom the phone\n");
    phone.sync();
    pc.write("Notes/note.md", "one\nfrom the pc\n");
    let report = pc.sync();

    assert_eq!(pc.text("Notes/note.md"), "one\nfrom the pc\n");
    let copy = Pair::copy_of(&pc.files("Notes"), "note", "Phone", ".md");
    assert_eq!(
        pc.text(&format!("Notes/{copy}")).replace("\r\n", "\n"),
        "one\nfrom the phone\n"
    );
    assert_eq!(report.conflicts.len(), 1);
    assert_eq!(report.conflicts[0].path, "Notes/note.md");
    assert_eq!(report.conflicts[0].other_path, format!("Notes/{copy}"));
    assert_eq!(report.conflicts[0].other.device, "Phone");
    assert_eq!(report.conflicts[0].mine.device, "PC");
    for file in pc.files("Notes") {
        let text = pc.text(&format!("Notes/{file}"));
        assert!(
            !text.contains("<<<<<<<") && !text.contains(">>>>>>>"),
            "{file}"
        );
    }
    assert_eq!(pc.status(), "");

    phone.sync();
    assert!(phone.exists(&format!("Notes/{copy}")));
    assert_eq!(
        phone.text("Notes/note.md").replace("\r\n", "\n"),
        "one\nfrom the pc\n"
    );
}

#[test]
fn a_commit_without_a_device_line_is_from_other_device() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("note.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let other = sandbox.device("Octarine");
    other.write("note.md", "theirs\n");
    other.git(&["commit", "-qam", "plain commit"]);
    other.git(&["push", "-q"]);
    pc.write("note.md", "mine\n");
    pc.sync();

    let copy = Pair::copy_of(&pc.files(""), "note", "other device", ".md");
    assert_eq!(pc.text(&copy), "theirs\n");
}

#[test]
fn a_second_conflict_does_not_overwrite_the_first_copy() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("note.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    for round in ["a", "b"] {
        phone.sync();
        phone.write("note.md", format!("phone {round}\n"));
        phone.sync();
        pc.write("note.md", format!("pc {round}\n"));
        pc.sync();
    }
    let mut kept: Vec<String> = pc.files("").iter().map(|f| pc.text(f)).collect();
    kept.sort();
    assert_eq!(kept, ["pc b\n", "phone a\n", "phone b\n"]);
}

#[test]
fn delete_against_edit_keeps_the_edit() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("mine.md", b"one\n"), ("theirs.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.remove("mine.md");
    phone.write("theirs.md", "edited on the phone\n");
    phone.sync();
    pc.write("mine.md", "edited on the pc\n");
    pc.remove("theirs.md");
    pc.sync();

    assert_eq!(pc.text("mine.md"), "edited on the pc\n");
    assert_eq!(pc.text("theirs.md").trim_end(), "edited on the phone");
    assert_eq!(pc.status(), "");
    phone.sync();
    assert_eq!(phone.text("mine.md").trim_end(), "edited on the pc");
}

#[test]
fn a_binary_conflict_keeps_both() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("image.png", b"\x89PNG\x00\x01\r\n\x02")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("image.png", b"\x89PNG\x00phone\r\n\n");
    phone.sync();
    pc.write("image.png", b"\x89PNG\x00pc\r\n\n");
    pc.sync();

    assert_eq!(pc.read("image.png"), b"\x89PNG\x00pc\r\n\n");
    let copy = Pair::copy_of(&pc.files(""), "image", "Phone", ".png");
    assert_eq!(pc.read(&copy), b"\x89PNG\x00phone\r\n\n");
    assert_eq!(pc.status(), "");
}

#[test]
fn the_graph_layout_merges_by_item() {
    let sandbox = Sandbox::new(false);
    let base = "{\"placed\":[\n{\"path\":\"a.md\",\"x\":1.0,\"y\":1.0},\n{\"path\":\"b.md\",\"x\":1.0,\"y\":1.0}\n],\"left_out\":[\"Old\"]}\n";
    sandbox.seed(&[(".folium/graph.json", base.as_bytes())]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write(
        ".folium/graph.json",
        "{\"placed\":[\n{\"path\":\"a.md\",\"x\":2.0,\"y\":2.0},\n{\"path\":\"b.md\",\"x\":5.0,\"y\":5.0},\n{\"path\":\"c.md\",\"x\":3.0,\"y\":3.0}\n],\"left_out\":[\"Old\",\"Phone\"]}\n",
    );
    phone.sync();
    // The newer commit wins an item that both moved. Commit times have a step of one second.
    std::thread::sleep(std::time::Duration::from_millis(1100));
    pc.write(
        ".folium/graph.json",
        "{\"placed\":[\n{\"path\":\"a.md\",\"x\":9.0,\"y\":9.0},\n{\"path\":\"b.md\",\"x\":1.0,\"y\":1.0},\n{\"path\":\"d.md\",\"x\":4.0,\"y\":4.0}\n],\"left_out\":[\"Pc\"]}\n",
    );
    let report = pc.sync();

    assert!(report.conflicts.is_empty());
    let merged: serde_json::Value =
        serde_json::from_str(&pc.text(".folium/graph.json")).expect("json");
    let places: Vec<(String, f64)> = merged["placed"]
        .as_array()
        .expect("placed")
        .iter()
        .map(|p| {
            (
                p["path"].as_str().unwrap().to_string(),
                p["x"].as_f64().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        places,
        [("a.md", 9.0), ("b.md", 5.0), ("c.md", 3.0), ("d.md", 4.0)]
            .map(|(p, x)| (p.to_string(), x))
    );
    assert_eq!(merged["left_out"], serde_json::json!(["Pc", "Phone"]));
}

#[test]
fn a_refused_push_succeeds_after_another_merge() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("start.md", b"start\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    pc.write("pc.md", "pc\n");
    pc.commit();
    pc.merge();
    phone.write("phone.md", "phone\n");
    phone.sync();

    assert_eq!(pc.push(), PushResult::Rejected);
    pc.merge();
    assert_eq!(pc.push(), PushResult::Pushed);
    assert_eq!(pc.push(), PushResult::UpToDate);
    assert!(pc.exists("phone.md"));
}

#[test]
fn unrelated_histories_are_not_joined() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("start.md", b"start\n")]);
    let mut pc = sandbox.device("PC");
    pc.git(&["checkout", "-q", "--orphan", "fresh"]);
    pc.git(&["commit", "-qm", "again"]);
    pc.git(&["branch", "-qM", "main"]);
    pc.git(&["branch", "-q", "--set-upstream-to=origin/main"]);
    pc.reopen();
    pc.backend.fetch().expect("fetch");

    assert_eq!(pc.try_merge(), Err(SyncError::UnrelatedHistories));
}
