use folium_lib::services::artifacts::{ArtifactGuard, BrowserArguments};
use serde_json::Value;
use tauri::http::HeaderMap;

// The release config and the files that are merged over it, read as the build reads them.
struct Configs;

impl Configs {
    const RELEASE: &str = include_str!("../../../tauri.conf.json");
    const DEV: &str = include_str!("../../../tauri.dev.conf.json");

    fn parse(text: &str) -> Value {
        serde_json::from_str(text).expect("the config is JSON")
    }

    fn arguments(config: &Value) -> Vec<String> {
        config["app"]["windows"][0]["additionalBrowserArgs"]
            .as_str()
            .expect("browser arguments")
            .split(' ')
            .map(str::to_string)
            .collect()
    }
}

#[test]
fn the_release_config_sends_all_traffic_to_a_dead_proxy_with_no_exception() {
    let release = Configs::parse(Configs::RELEASE);
    let arguments = Configs::arguments(&release);

    for argument in [
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--proxy-server=http://127.0.0.1:9",
        "--proxy-bypass-list=<-loopback>",
    ] {
        assert!(arguments.iter().any(|a| a == argument), "{argument}");
    }
    let security = release["app"]["security"].to_string();
    assert!(!security.contains("localhost:1420"), "{security}");
    assert!(release["app"]["security"]["devCsp"].is_null());
}

#[test]
fn the_dev_config_adds_only_the_dev_server_to_the_proxy_exceptions() {
    let release = Configs::arguments(&Configs::parse(Configs::RELEASE));
    let dev = Configs::arguments(&Configs::parse(Configs::DEV));

    let expected: Vec<String> = release
        .iter()
        .map(
            |argument| match argument.starts_with("--proxy-bypass-list=") {
                true => format!("{argument};localhost:1420;localhost:1421"),
                false => argument.clone(),
            },
        )
        .collect();
    assert_eq!(dev, expected);
}

#[test]
fn a_request_from_the_artifact_protocol_is_told_apart_from_the_app() {
    let from = |origin: &str| {
        let mut headers = HeaderMap::new();
        headers.insert("Origin", origin.parse().unwrap());
        ArtifactGuard::from_artifact(&headers)
    };

    assert!(from("http://artifact.localhost"));
    assert!(from("https://artifact.localhost"));
    assert!(from("HTTP://Artifact.Localhost"));
    assert!(from("artifact://localhost"));
    assert!(!from("http://tauri.localhost"));
    assert!(!from("tauri://localhost"));
    assert!(!from("http://localhost:1420"));
    assert!(!ArtifactGuard::from_artifact(&HeaderMap::new()));
}

#[test]
fn the_app_refuses_a_command_that_comes_from_an_artifact() {
    let app = include_str!("../../../src/folium_app.rs");

    assert!(app.contains("ArtifactGuard::from_artifact(invoke.message.headers())"));
}

#[test]
fn the_app_page_frames_only_the_artifact_protocol() {
    let release = Configs::parse(Configs::RELEASE);
    let policy = release["app"]["security"]["csp"].as_str().unwrap();

    let frames = policy
        .split(';')
        .map(str::trim)
        .find(|directive| directive.starts_with("frame-src"));

    assert_eq!(
        frames,
        Some("frame-src http://artifact.localhost artifact:")
    );
}

#[test]
fn the_window_keeps_its_network_block_only_while_the_setting_is_off() {
    let release = Configs::parse(Configs::RELEASE);
    let written = release["app"]["windows"][0]["additionalBrowserArgs"]
        .as_str()
        .unwrap();

    assert_eq!(BrowserArguments::of(written, false), written);

    let open = BrowserArguments::of(written, true);
    assert!(!open.contains("proxy"), "{open}");
    assert!(!open.contains("webrtc"), "{open}");
    assert!(open.contains("--disable-features="), "{open}");
}
