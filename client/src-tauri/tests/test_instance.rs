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
