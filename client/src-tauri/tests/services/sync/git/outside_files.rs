use common::structs::sync::backend::OutsideChange;
use git2::build::TreeUpdateBuilder;
use git2::{FileMode, Repository, Signature};

use super::device::Device;
use super::sandbox::Sandbox;

struct Commits;

impl Commits {
    // The lines of the last commit that name files.
    fn lines(device: &Device<'_>) -> Vec<String> {
        device
            .git(&["log", "-1", "--format=%B"])
            .lines()
            .filter(|line| line.starts_with("Folium-Outside:"))
            .map(str::to_string)
            .collect()
    }

    // The time of the last commit.
    fn time(device: &Device<'_>) -> u64 {
        let seconds = device.git(&["log", "-1", "--format=%ct"]);
        seconds.trim().parse::<u64>().expect("seconds") * 1000
    }

    fn change(path: &str, at_ms: u64) -> OutsideChange {
        OutsideChange {
            path: Device::path(path),
            at_ms,
            before: None,
            before_text: None,
        }
    }

    // The files and times alone, without the text from before.
    fn named(outside: &[OutsideChange]) -> Vec<OutsideChange> {
        outside
            .iter()
            .map(|change| Self::change(change.path.as_str(), change.at_ms))
            .collect()
    }

    fn before(outside: &[OutsideChange]) -> Vec<Option<&[u8]>> {
        outside
            .iter()
            .map(|change| change.before_text.as_deref())
            .collect()
    }
}

#[test]
fn a_commit_names_the_files_of_another_program() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    pc.write("a.md", "changed\n");
    pc.write("Beds/Water plan.md", "water\n");
    pc.write("typed.md", "typed\n");

    pc.commit_outside(&["a.md", "Beds/Water plan.md"]);

    assert_eq!(
        pc.git(&["log", "-1", "--format=%B"]).trim_end(),
        "Update 3 files from PC\n\n\
         Folium-Device: PC\n\
         Folium-Outside: Beds/Water plan.md\n\
         Folium-Outside: a.md"
    );
}

#[test]
fn a_file_that_did_not_change_is_not_named() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[
        ("a.md", b"a\n"),
        ("same.md", b"same\n"),
        ("old.md", b"old\n"),
    ]);
    let mut pc = sandbox.device("PC");
    pc.write("a.md", "changed\n");
    pc.remove("old.md");

    pc.commit_outside(&["a.md", "same.md", "old.md", "never.md"]);

    assert_eq!(Commits::lines(&pc), ["Folium-Outside: a.md"]);
}

#[test]
fn a_path_with_a_line_end_cannot_add_a_line() {
    // Windows takes no name with a line feed, but it takes the next-line character.
    let end = if cfg!(windows) { '\u{85}' } else { '\n' };
    let odd = format!("one{end}two.md");
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    pc.write(&odd, "odd\n");
    pc.write("ok.md", "ok\n");

    pc.commit_outside(&[&odd, "ok.md"]);

    assert_eq!(
        pc.git(&["log", "-1", "--format=%B"]).trim_end(),
        "Update 2 files from PC\n\nFolium-Device: PC\nFolium-Outside: ok.md"
    );
}

#[test]
fn over_200_files_give_one_line() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let names: Vec<String> = (0..201).map(|n| format!("Seeds/{n:03}.md")).collect();
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    for name in &names {
        pc.write(name, "seed\n");
    }

    pc.commit_outside(&names);
    assert_eq!(Commits::lines(&pc), ["Folium-Outside: *"]);

    for name in &names[..200] {
        pc.write(name, "sown\n");
    }
    pc.commit_outside(&names);
    assert_eq!(Commits::lines(&pc).len(), 200);
}

#[test]
fn a_merge_gives_the_named_files() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("a.md", "by an agent\n");
    phone.write("typed.md", "typed\n");
    phone.commit_outside(&["a.md"]);
    phone.push();

    let report = pc.merge();

    assert_eq!(
        Commits::named(&report.outside),
        [Commits::change("a.md", Commits::time(&phone))]
    );
}

#[test]
fn a_commit_of_another_git_program_counts_whole() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("old.md", b"old\n")]);
    let mut pc = sandbox.device("PC");
    let other = sandbox.device("Phone");
    other.write("a.md", "first\n");
    other.write("b.md", "b\n");
    other.remove("old.md");
    sandbox.commit_with(&other.root, 1_000_000_000, "by hand");
    other.write("b.md", "again\n");
    sandbox.commit_with(&other.root, 2_000_000_000, "once more");
    other.git(&["push", "-q"]);

    let report = pc.merge();

    assert_eq!(
        Commits::named(&report.outside),
        [
            Commits::change("a.md", 1_000_000_000_000),
            Commits::change("b.md", 2_000_000_000_000),
        ]
    );
}

#[test]
fn a_folium_commit_with_no_such_line_gives_nothing() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("typed.md", "typed\n");
    phone.commit();
    // A line above the last part of a message says nothing.
    phone.write("a.md", "two\n");
    sandbox.commit_with(
        &phone.root,
        1_000_000_000,
        "Update\n\nFolium-Outside: a.md\n\nFolium-Device: Old",
    );
    phone.push();

    let report = pc.merge();

    assert_eq!(report.outside, []);
}

// Its parts come from their own commits.
#[test]
fn a_merge_commit_gives_nothing_of_its_own() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let other = sandbox.device("Phone");
    let by_folium = "Update\n\nFolium-Device: Phone";
    other.git(&["checkout", "-q", "-b", "side"]);
    other.write("side.md", "side\n");
    sandbox.commit_with(&other.root, 1_000_000_000, by_folium);
    other.git(&["checkout", "-q", "main"]);
    other.write("main.md", "main\n");
    sandbox.commit_with(&other.root, 1_000_000_100, by_folium);
    other.git(&["merge", "-q", "--no-ff", "side", "-m", "Merge side"]);
    other.git(&["push", "-q"]);

    let report = pc.merge();

    assert_eq!(report.outside, []);
}

#[test]
fn a_renamed_file_is_given_by_its_present_name() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("plan.md", "one\ntwo\nthree\n");
    phone.write("gone.md", "gone\n");
    phone.commit_outside(&["plan.md", "gone.md"]);
    let named = Commits::time(&phone);
    std::fs::rename(phone.root.join("plan.md"), phone.root.join("Water.md")).expect("rename");
    phone.remove("gone.md");
    phone.commit();
    phone.push();

    let report = pc.merge();

    assert_eq!(
        Commits::named(&report.outside),
        [Commits::change("Water.md", named)]
    );
}

#[cfg(windows)]
#[test]
fn a_merge_that_a_later_scan_finishes_keeps_the_names() {
    use std::os::windows::fs::OpenOptionsExt;

    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("a.md", "by an agent\n");
    phone.commit_outside(&["a.md"]);
    phone.push();
    // Others may read, but not write, replace or delete.
    let held = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(pc.root.join("a.md"))
        .expect("open");
    pc.merge();
    assert_eq!(pc.text("a.md"), "a\n");
    drop(held);

    let scan = pc.scan();

    assert_eq!(pc.text("a.md"), "by an agent\n");
    assert_eq!(
        Commits::named(&scan.recovered.outside),
        [Commits::change("a.md", Commits::time(&phone))]
    );
    assert_eq!(
        Commits::before(&scan.recovered.outside),
        [Some(&b"a\n"[..])]
    );
}

#[test]
fn the_text_from_before_has_the_line_ends_of_this_checkout() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("a.md", "a\r\ntyped\r\n");
    phone.commit();
    phone.write("a.md", "a\r\ntyped\r\nby an agent\r\n");
    phone.commit_outside(&["a.md"]);
    phone.push();

    let report = pc.merge();

    assert_eq!(pc.text("a.md"), "a\r\ntyped\r\nby an agent\r\n");
    assert_eq!(
        Commits::before(&report.outside),
        [Some(&b"a\r\ntyped\r\n"[..])]
    );
}

#[test]
fn a_renamed_file_gives_the_text_of_its_old_name() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("plan.md", b"one\ntwo\nthree\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("plan.md", "one\ntwo\nfour\n");
    phone.commit_outside(&["plan.md"]);
    std::fs::rename(phone.root.join("plan.md"), phone.root.join("Water.md")).expect("rename");
    phone.commit();
    phone.push();

    let report = pc.merge();

    assert_eq!(
        Commits::before(&report.outside),
        [Some(&b"one\ntwo\nthree\n"[..])]
    );
}

#[test]
fn a_device_with_commits_of_its_own_gets_no_text() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("a.md", "by an agent\n");
    phone.commit_outside(&["a.md"]);
    phone.push();
    pc.write("own.md", "own\n");
    pc.commit();

    let report = pc.merge();

    assert_eq!(Commits::before(&report.outside), [None]);
}

// The text from before such a commit can lack what is read here already.
#[test]
fn a_commit_beside_what_is_here_gives_no_text() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("b.md", b"b\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    let mut laptop = sandbox.device("Laptop");
    phone.write("a.md", "typed\n");
    phone.commit();
    phone.push();
    pc.merge();
    laptop.write("b.md", "by an agent\n");
    laptop.commit_outside(&["b.md"]);
    laptop.merge();
    laptop.push();

    let report = pc.merge();

    assert_eq!(Commits::before(&report.outside), [None]);
}

// Commits that the git program cannot make on this system: with a link, and with a name that no
// file here can have.
struct Trees;

impl Trees {
    fn commit(device: &Device<'_>, files: &[(&str, &str, FileMode)], gone: &[&str], message: &str) {
        let repo = Repository::open(&device.root).expect("repo");
        let parent = repo.head().and_then(|h| h.peel_to_commit()).expect("head");
        let mut tree = TreeUpdateBuilder::new();
        for path in gone {
            tree.remove(*path);
        }
        for (path, text, mode) in files {
            let blob = repo.blob(text.as_bytes()).expect("blob");
            tree.upsert(*path, blob, *mode);
        }
        let id = tree
            .create_updated(&repo, &parent.tree().expect("tree"))
            .expect("tree");
        let tree = repo.find_tree(id).expect("tree");
        let by = Signature::now("Tester", "tester@example.invalid").expect("signature");
        repo.commit(Some("HEAD"), &by, &by, message, &tree, &[&parent])
            .expect("commit");
    }
}

#[test]
fn each_note_of_one_commit_gets_its_own_text_from_before() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("start.md", b"start\n")]);
    let mut pc = sandbox.device("PC");
    let phone = sandbox.device("Phone");
    let large = "a line of the long list\n".repeat(50_000);
    // No file can have this name, so the checkout of it fails. It gets a name that a file can
    // have, and only its text from before is under the long one.
    let long = format!("{}.md", "seed".repeat(100));
    let kept = "one\ntwo\nthree\nfour\nfive\n";
    let mut files = vec![
        ("a.md".to_string(), "mint\n", FileMode::Blob),
        // Read as a pattern, this name would also take the one above.
        ("[a].md".to_string(), "sage\n", FileMode::Blob),
        ("Beds/b.md".to_string(), "rue\n", FileMode::Blob),
        ("large.md".to_string(), large.as_str(), FileMode::Blob),
        ("link.md".to_string(), "a.md", FileMode::Link),
        (long.clone(), kept, FileMode::Blob),
    ];
    if !cfg!(windows) {
        files.push(("a*.md".to_string(), "sorrel\n", FileMode::Blob));
        files.push(("a?.md".to_string(), "cress\n", FileMode::Blob));
    }
    let typed: Vec<(&str, &str, FileMode)> = files
        .iter()
        .map(|(path, text, mode)| (path.as_str(), *text, *mode))
        .collect();
    Trees::commit(&phone, &typed, &[], "Update\n\nFolium-Device: Phone");
    let renamed = format!("{kept}six\n");
    let mut changed: Vec<(&str, &str, FileMode)> = files
        .iter()
        .filter(|(path, ..)| *path != long)
        .map(|(path, _, mode)| (path.as_str(), "by an agent\n", *mode))
        .collect();
    changed.push(("long.md", renamed.as_str(), FileMode::Blob));
    Trees::commit(
        &phone,
        &changed,
        &[long.as_str()],
        "Update\n\nFolium-Device: Phone\nFolium-Outside: *",
    );
    phone.git(&["push", "-q"]);

    let report = pc.merge();

    let mut expected: Vec<(&str, Option<&str>)> = files
        .iter()
        .map(|(path, text, mode)| {
            let none = *mode == FileMode::Link || path == "large.md" || *path == long;
            let path = if *path == long { "long.md" } else { path };
            (path, (!none).then_some(*text))
        })
        .collect();
    expected.sort();
    let found: Vec<(&str, Option<&str>)> = report
        .outside
        .iter()
        .map(|change| {
            let text = change.before_text.as_deref();
            let text = text.map(|bytes| std::str::from_utf8(bytes).expect("utf8"));
            (change.path.as_str(), text)
        })
        .collect();
    assert_eq!(found, expected);
}
