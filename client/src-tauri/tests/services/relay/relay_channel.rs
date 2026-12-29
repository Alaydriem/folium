use std::path::Path;

use folium_lib::services::relay::RelayChannel;

use super::super::sync::git::sandbox::Sandbox;

const FIRST: &str = "1111111111111111111111111111111111111111";

#[test]
fn the_web_and_the_ssh_address_of_one_repo_give_one_channel() {
    let channel = RelayChannel::of(FIRST, "https://example.org/garden/notes.git");
    assert_eq!(channel.len(), 48);
    assert!(
        channel
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    );
    for same in [
        "git@example.org:garden/notes",
        "ssh://git@EXAMPLE.org:22/garden/notes.git",
        "https://example.org:443/garden/notes/",
        "https://example.org/Garden/Notes.GIT",
        "git@Example.org:GARDEN/notes",
    ] {
        assert_eq!(RelayChannel::of(FIRST, same), channel, "{same}");
    }
    for other in [
        "https://example.org/someone/notes.git",
        "https://other.example.org/garden/notes.git",
    ] {
        assert_ne!(RelayChannel::of(FIRST, other), channel, "{other}");
    }
    let other_history = "2".repeat(40);
    assert_ne!(
        RelayChannel::of(&other_history, "https://example.org/garden/notes.git"),
        channel
    );
}

#[test]
fn two_people_with_one_repo_find_the_same_first_commit() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("beans.md", b"beans")]);
    let one = sandbox.device("One");
    let two = sandbox.device("Two");
    let first = RelayChannel::first_commit(&one.root).expect("a first commit");
    assert_eq!(RelayChannel::first_commit(&two.root), Some(first));
}

#[test]
fn a_repo_with_several_first_commits_takes_the_smallest() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("beans.md", b"beans")]);
    let device = sandbox.device("One");
    let one = device.git(&["rev-parse", "HEAD"]).trim().to_string();
    device.git(&["checkout", "-q", "--orphan", "other"]);
    device.write("peas.md", "peas");
    device.git(&["add", "-A"]);
    device.git(&["commit", "-qm", "another start"]);
    let two = device.git(&["rev-parse", "HEAD"]).trim().to_string();
    device.git(&["checkout", "-q", "main"]);
    device.git(&[
        "merge",
        "-q",
        "--allow-unrelated-histories",
        "-m",
        "join",
        "other",
    ]);

    let smallest = one.min(two);
    assert_eq!(RelayChannel::first_commit(&device.root), Some(smallest));
}

#[test]
fn a_shallow_clone_has_no_channel() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("beans.md", b"beans")]);
    let device = sandbox.device("One");
    device.write("peas.md", "peas");
    device.git(&["add", "-A"]);
    device.git(&["commit", "-qm", "more"]);
    device.git(&["push", "-q", "origin", "HEAD"]);
    let remote = format!("file:///{}", sandbox.remote_url().trim_start_matches('/'));
    sandbox.git(
        sandbox.path(),
        &["clone", "-q", "--depth", "1", &remote, "shallow"],
    );
    let shallow = sandbox.path().join("shallow");
    assert!(Path::new(&shallow).join("peas.md").exists());
    assert_eq!(RelayChannel::first_commit(&shallow), None);
}
