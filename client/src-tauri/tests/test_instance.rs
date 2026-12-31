use std::ffi::OsStr;

use folium_lib::test_instance::TestInstance;

const TEST: &str = "com.alaydriem.folium.e2e";

#[test]
fn a_name_gives_the_test_program_an_identifier_of_its_own() {
    let made = TestInstance::identifier(TEST, OsStr::new("sync"));
    assert_eq!(made.as_deref(), Some("com.alaydriem.folium.e2e.sync"));
}

// The folders of the installed program must never be within reach.
#[test]
fn a_program_for_people_keeps_its_identifier() {
    let made = TestInstance::identifier("com.alaydriem.folium", OsStr::new("sync"));
    assert_eq!(made, None);
}

#[test]
fn a_name_that_could_leave_its_folder_is_refused() {
    for name in ["", "..", r"a\b", "a/b", "A b"] {
        assert_eq!(
            TestInstance::identifier(TEST, OsStr::new(name)),
            None,
            "{name}"
        );
    }
}

#[test]
fn the_port_stands_after_the_arguments_of_the_window() {
    let made =
        TestInstance::browser_arguments("--proxy-server=a", OsStr::new("9341"), OsStr::new(""));
    assert_eq!(
        made.as_deref(),
        Some(
            "--proxy-server=a --remote-debugging-port=9341 --disable-backgrounding-occluded-windows"
        )
    );
}

#[test]
fn a_port_that_holds_another_argument_is_refused() {
    let made = TestInstance::browser_arguments("", OsStr::new("9341 --no-sandbox"), OsStr::new(""));
    assert_eq!(made, None);
}

#[test]
fn only_the_switches_of_the_probe_can_come_along() {
    let made = |also| TestInstance::browser_arguments("", OsStr::new("9341"), OsStr::new(also));
    assert!(
        made("--no-proxy-server")
            .unwrap()
            .ends_with(" --no-proxy-server")
    );
    assert_eq!(made("--no-sandbox"), None);
    assert_eq!(made("--no-proxy-server --no-sandbox"), None);
}
