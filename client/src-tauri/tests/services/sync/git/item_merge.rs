use std::time::Duration;

use super::sandbox::Sandbox;

const LOOK: &str = ".folium/look.json";

#[test]
fn two_devices_that_change_the_look_of_different_folders_keep_both() {
    let sandbox = Sandbox::new(false);
    let base = "{\"covers\":[],\"folders\":[\n{\"color\":\"Sun\",\"path\":\"Beds\"}\n],\"pins\":[\n\"a.md\"\n]}\n";
    sandbox.seed(&[(LOOK, base.as_bytes())]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write(
        LOOK,
        "{\"covers\":[\n{\"cover\":\"p.png\",\"path\":\"a.md\"}\n],\"folders\":[\n{\"color\":\"Sun\",\"path\":\"Beds\"},\n{\"color\":\"Neon\",\"path\":\"Shed\"}\n],\"pins\":[\n\"a.md\",\n\"phone.md\"\n]}\n",
    );
    phone.sync();
    pc.write(
        LOOK,
        "{\"covers\":[],\"folders\":[\n{\"color\":\"Sun\",\"path\":\"Beds\"},\n{\"icon\":\"plant\",\"path\":\"Garden\"}\n],\"pins\":[\n\"pc.md\"\n]}\n",
    );

    let report = pc.sync();

    assert!(report.conflicts.is_empty(), "{report:?}");
    assert_eq!(
        pc.text(LOOK),
        "{\"covers\":[\n{\"cover\":\"p.png\",\"path\":\"a.md\"}\n],\"folders\":[\n{\"color\":\"Sun\",\"path\":\"Beds\"},\n{\"icon\":\"plant\",\"path\":\"Garden\"},\n{\"color\":\"Neon\",\"path\":\"Shed\"}\n],\"pins\":[\n\"pc.md\",\n\"phone.md\"\n]}\n"
    );
    phone.sync();
    assert_eq!(phone.text(LOOK), pc.text(LOOK));
}

#[test]
fn two_devices_that_change_the_look_of_different_sets_keep_both() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write(LOOK, "{\"sets\":[\n{\"path\":\"Icons\"}\n]}\n");
    phone.sync();
    pc.write(LOOK, "{\"sets\":[\n{\"path\":\"Badges\"}\n]}\n");

    let report = pc.sync();

    assert!(report.conflicts.is_empty(), "{report:?}");
    assert_eq!(
        pc.text(LOOK),
        "{\"sets\":[\n{\"path\":\"Badges\"},\n{\"path\":\"Icons\"}\n]}\n"
    );
}

#[test]
fn the_newer_device_wins_the_look_of_one_folder() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write(
        LOOK,
        "{\"folders\":[\n{\"color\":\"Leaf\",\"path\":\"Garden\"}\n]}\n",
    );
    phone.sync();
    // Commit times have a step of one second.
    std::thread::sleep(Duration::from_millis(1100));
    pc.write(
        LOOK,
        "{\"folders\":[\n{\"color\":\"Clay\",\"path\":\"Garden\"}\n]}\n",
    );

    let report = pc.sync();

    assert!(report.conflicts.is_empty(), "{report:?}");
    assert_eq!(
        pc.text(LOOK),
        "{\"folders\":[\n{\"color\":\"Clay\",\"path\":\"Garden\"}\n]}\n"
    );
    assert_eq!(pc.files(".folium"), ["look.json"]);
}
