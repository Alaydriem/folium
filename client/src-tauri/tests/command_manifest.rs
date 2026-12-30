use std::collections::BTreeSet;

// A command has to be named in three places. Read as text, because none of the three can be
// read from the built library.
struct CommandManifest;

impl CommandManifest {
    const BUILD_SCRIPT: &str = include_str!("../build.rs");
    const APP: &str = include_str!("../src/folium_app.rs");
    const CAPABILITY: &str = include_str!("../capabilities/default.json");

    fn declared() -> BTreeSet<String> {
        let list = Self::between(Self::BUILD_SCRIPT, "COMMANDS: &[&str] = &[", "];");
        list.split(',')
            .map(|name| name.trim().trim_matches('"').to_string())
            .filter(|name| !name.is_empty())
            .collect()
    }

    fn handled() -> BTreeSet<String> {
        let list = Self::between(Self::APP, "generate_handler![", "]");
        list.split(',')
            .filter_map(|path| path.trim().rsplit("::").next())
            .filter(|name| !name.is_empty())
            .map(str::to_string)
            .collect()
    }

    // App permissions have no plugin prefix. `allow-list-repos` names `list_repos`.
    fn allowed() -> BTreeSet<String> {
        let capability: serde_json::Value =
            serde_json::from_str(Self::CAPABILITY).expect("the capability is JSON");
        capability["permissions"]
            .as_array()
            .expect("a permission list")
            .iter()
            .filter_map(|permission| permission.as_str())
            .filter(|permission| !permission.contains(':'))
            .filter_map(|permission| permission.strip_prefix("allow-"))
            .map(|name| name.replace('-', "_"))
            .collect()
    }

    fn between<'a>(text: &'a str, start: &str, end: &str) -> &'a str {
        let from = text.find(start).expect(start) + start.len();
        let length = text[from..].find(end).expect(end);
        &text[from..from + length]
    }
}

#[test]
fn every_command_is_declared_handled_and_allowed_for_the_main_window() {
    let handled = CommandManifest::handled();

    assert!(!handled.is_empty());
    assert_eq!(CommandManifest::declared(), handled, "build.rs");
    assert_eq!(
        CommandManifest::allowed(),
        handled,
        "capabilities/default.json"
    );
}

// An artifact preview is a window of the app too. No capability may reach it.
#[test]
fn only_the_main_window_has_a_capability() {
    let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
    let mut read = 0;
    for file in std::fs::read_dir(folder).expect("the capabilities folder") {
        let path = file.expect("an entry").path();
        let text = std::fs::read_to_string(&path).expect("a text file");
        let capability: serde_json::Value = serde_json::from_str(&text).expect("JSON");
        assert_eq!(
            capability["windows"],
            serde_json::json!(["main"]),
            "{}",
            path.display()
        );
        assert!(capability.get("webviews").is_none(), "{}", path.display());
        read += 1;
    }
    assert!(read > 0);
}

// The package of the system links has commands that register and read a link. No page gets one.
#[test]
fn no_page_has_a_permission_of_the_link_package() {
    let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
    let mut read = 0;
    for file in std::fs::read_dir(folder).expect("the capabilities folder") {
        let path = file.expect("an entry").path();
        let text = std::fs::read_to_string(&path).expect("a text file");
        let capability: serde_json::Value = serde_json::from_str(&text).expect("JSON");
        for permission in capability["permissions"].as_array().expect("a list") {
            let name = permission
                .as_str()
                .or_else(|| permission["identifier"].as_str())
                .expect("a name");
            assert!(!name.starts_with("deep-link:"), "{}", path.display());
        }
        read += 1;
    }
    assert!(read > 0);
}
