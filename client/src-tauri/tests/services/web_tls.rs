const TLS: &str = include_str!("../../src/services/web_tls.rs");
const BUILD: &str = include_str!("../../build.rs");

// Read as text: the code is only in an Android build, and a release build with the variable must
// not exist.
#[test]
fn the_test_root_is_only_for_debug_builds() {
    let (before, _) = TLS
        .split_once("option_env!(\"FOLIUM_TEST_ROOT\")")
        .expect("the use of the test root");
    let condition = &before[before.rfind("#[cfg(").expect("a condition")..];
    assert!(
        condition.starts_with("#[cfg(all(target_os = \"android\", debug_assertions))]\n"),
        "{condition}"
    );
    // Nothing else sits between the condition and the use.
    assert_eq!(condition.matches("fn ").count(), 1, "{condition}");

    let run = &BUILD[BUILD.find("fn run() {").expect("run")..];
    let first = run.lines().nth(1).unwrap().trim();
    assert_eq!(first, "Self::refuse_test_root();");
    let refuse = &BUILD[BUILD.find("fn refuse_test_root() {").expect("the check")..];
    let refuse = &refuse[..refuse.find("\n    }\n").unwrap()];
    assert!(refuse.contains("!= Ok(\"debug\")"), "{refuse}");
    assert!(refuse.contains("panic!("), "{refuse}");
}
