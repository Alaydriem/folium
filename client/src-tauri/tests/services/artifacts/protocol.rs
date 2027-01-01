use std::fs;

use common::structs::AppSettings;
use folium_lib::services::artifacts::ArtifactProtocol;
use tauri::http::{Request, Response};

use crate::services::files::fixture::Fixture;
use crate::services::outside::soil_logger::SoilLogger;

// A repo with one artifact in a folder, and the protocol that serves it.
struct Served {
    fixture: Fixture,
    protocol: std::sync::Arc<ArtifactProtocol>,
}

impl Served {
    fn new() -> Self {
        let fixture = Fixture::new();
        fixture.write("art/page.html", b"<h1>page</h1>");
        fixture.write("art/app.js", b"1");
        fixture.write("art/deep/dot.png", b"png");
        fixture.write("art/note.md", b"secret");
        fixture.write("art/data.json", b"{}");
        fixture.write("art/.hidden/x.js", b"1");
        fixture.write("art/.env.js", b"1");
        fixture.write("outside.js", b"1");
        fixture.write("note.md", b"secret");
        fixture.write(".attachments/My picture.svg", b"<svg/>");
        let protocol = ArtifactProtocol::new_shared(fixture.repos.clone());
        Self { fixture, protocol }
    }

    fn page(&self) -> String {
        let path = Fixture::path("art/page.html");
        self.protocol.page_url(Fixture::REPO, &path).unwrap()
    }

    // The address of the artifact's folder, with the slash.
    fn folder(&self) -> String {
        let page = self.page();
        page[..page.rfind('/').unwrap() + 1].to_string()
    }

    // The request as the protocol gets it: the webview gives only the path to look at.
    async fn get(&self, url: &str) -> Response<Vec<u8>> {
        let path = url.split_once("localhost").unwrap().1.to_string();
        let protocol = self.protocol.clone();
        tokio::task::spawn_blocking(move || {
            let request = Request::builder()
                .uri(format!("artifact://localhost{path}"))
                .body(Vec::new())
                .unwrap();
            protocol.serve(&request)
        })
        .await
        .unwrap()
    }

    async fn status(&self, relative: &str) -> u16 {
        let url = format!("{}{relative}", self.folder());
        self.get(&url).await.status().as_u16()
    }

    fn header<'a>(response: &'a Response<Vec<u8>>, name: &str) -> &'a str {
        response
            .headers()
            .get(name)
            .map_or("", |value| value.to_str().unwrap())
    }
}

#[tokio::test]
async fn serves_the_page_and_the_files_below_its_folder() {
    let served = Served::new();

    let page = served.get(&served.page()).await;

    assert_eq!(page.status().as_u16(), 200);
    assert_eq!(page.body(), b"<h1>page</h1>");
    assert_eq!(
        Served::header(&page, "content-type"),
        "text/html; charset=utf-8"
    );
    assert_eq!(Served::header(&page, "x-content-type-options"), "nosniff");
    assert_eq!(served.status("app.js").await, 200);
    assert_eq!(served.status("deep/dot.png").await, 200);
}

#[tokio::test]
async fn the_page_policy_runs_scripts_in_a_sandbox_with_no_network() {
    let served = Served::new();

    let page = served.get(&served.page()).await;
    let policy = Served::header(&page, "content-security-policy").to_string();

    assert!(policy.starts_with("sandbox allow-scripts;"), "{policy}");
    assert!(!policy.contains("allow-same-origin"));
    for directive in [
        "default-src 'none'",
        "connect-src data: blob:",
        "frame-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
    ] {
        assert!(policy.contains(directive), "{directive} in {policy}");
    }
    // Files load from this folder only, not from the whole protocol.
    let folder = served.folder();
    assert!(policy.contains(&folder), "{folder} in {policy}");
}

#[tokio::test]
async fn refuses_notes_data_files_and_dot_names() {
    let served = Served::new();

    for name in [
        "note.md",
        "data.json",
        ".hidden/x.js",
        ".env.js",
        "%2Ehidden/x.js",
        "deep",
        "",
        "missing.png",
    ] {
        assert_eq!(served.status(name).await, 404, "{name}");
    }
}

#[tokio::test]
async fn refuses_every_way_out_of_the_folder() {
    let served = Served::new();

    for name in [
        "../outside.js",
        "%2e%2e/outside.js",
        "..%2Foutside.js",
        "..%5Coutside.js",
        "deep/%2E%2E/%2E%2E/outside.js",
        "C:/Windows/win.ini",
        "%2Foutside.js",
    ] {
        assert_eq!(served.status(name).await, 404, "{name}");
    }
    let refused = served
        .get(&format!("{}../outside.js", served.folder()))
        .await;
    assert!(Served::header(&refused, "content-security-policy").starts_with("sandbox;"));
}

#[tokio::test]
async fn refuses_an_address_that_it_did_not_give() {
    let served = Served::new();
    let url = "http://artifact.localhost/test/art/page.html";

    assert_eq!(served.get(url).await.status().as_u16(), 404);
}

// A junction needs no right that a normal Windows account lacks, so the test always makes one.
#[cfg(windows)]
#[tokio::test]
async fn refuses_a_junction_that_leads_out_of_the_folder_or_the_repo() {
    let served = Served::new();
    let elsewhere = served.fixture.dir.path().join("elsewhere");
    fs::create_dir_all(&elsewhere).unwrap();
    fs::write(elsewhere.join("secret.js"), "1").unwrap();
    served.fixture.write("shared/inner.js", b"1");
    served.fixture.write(".private/inner.js", b"1");

    for (name, target) in [
        ("out", elsewhere),
        ("up", served.fixture.on_disk("shared")),
        ("dot", served.fixture.on_disk(".private")),
    ] {
        let link = served.fixture.on_disk("art").join(name);
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .args([&link, &target])
            .output()
            .unwrap();
        assert!(made.status.success(), "{made:?}");
    }

    assert_eq!(served.status("out/secret.js").await, 404);
    assert_eq!(served.status("up/inner.js").await, 404);
    assert_eq!(served.status("dot/inner.js").await, 404);
}

#[cfg(windows)]
#[tokio::test]
async fn refuses_an_artifact_folder_that_is_a_link_to_a_hidden_folder() {
    let served = Served::new();
    served
        .fixture
        .write(".private/page.html", b"<h1>hidden</h1>");
    let made = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .args([
            &served.fixture.on_disk("shown"),
            &served.fixture.on_disk(".private"),
        ])
        .output()
        .unwrap();
    assert!(made.status.success(), "{made:?}");
    let path = Fixture::path("shown/page.html");

    let url = served.protocol.page_url(Fixture::REPO, &path).unwrap();

    assert_eq!(served.get(&url).await.status().as_u16(), 404);
}

// The setting of this device, as the settings page saves it.
async fn external(served: &Served, on: bool) {
    let settings = served.fixture.repos.app_settings().await.unwrap();
    served
        .fixture
        .repos
        .set_app_settings(AppSettings {
            external_content: on,
            ..settings
        })
        .await
        .unwrap();
}

async fn policy_of(served: &Served, url: &str) -> String {
    let page = served.get(url).await;
    Served::header(&page, "content-security-policy").to_string()
}

fn sources<'a>(policy: &'a str, directive: &str) -> Vec<&'a str> {
    policy
        .split(';')
        .map(str::trim)
        .find_map(|one| one.strip_prefix(directive)?.strip_prefix(' '))
        .map_or_else(Vec::new, |rest| rest.split(' ').collect())
}

#[tokio::test]
async fn the_setting_opens_only_the_encrypted_network_to_a_page() {
    let served = Served::new();
    external(&served, true).await;

    let policy = policy_of(&served, &served.page()).await;

    assert!(policy.starts_with("sandbox allow-scripts;"), "{policy}");
    assert!(!policy.contains("allow-same-origin"), "{policy}");
    for directive in [
        "script-src",
        "style-src",
        "img-src",
        "font-src",
        "media-src",
        "frame-src",
        "connect-src",
    ] {
        assert!(
            sources(&policy, directive).contains(&"https:"),
            "{directive} in {policy}"
        );
    }
    assert!(
        sources(&policy, "connect-src").contains(&"wss:"),
        "{policy}"
    );
    assert_eq!(sources(&policy, "default-src"), ["'none'"]);
    assert_eq!(sources(&policy, "form-action"), ["'none'"]);
}

// The commands of the app answer on http://ipc.localhost.
#[tokio::test]
async fn no_setting_lets_a_page_reach_an_unencrypted_address() {
    let served = Served::new();
    let folder = served.folder();

    for on in [false, true] {
        external(&served, on).await;
        let policy = policy_of(&served, &served.page()).await;

        // The folder of the page is the one address with "http" that stays.
        let rest = policy.replace(&folder, "");
        for source in rest.split([' ', ';']) {
            assert!(!source.starts_with("http:"), "{source} in {policy}");
            assert!(!source.starts_with("ws:"), "{source} in {policy}");
            assert!(!source.contains("localhost"), "{source} in {policy}");
            assert_ne!(source, "*", "{policy}");
        }
    }
}

#[tokio::test]
async fn a_page_that_is_opened_again_follows_the_setting() {
    let served = Served::new();
    let url = served.page();

    external(&served, true).await;
    assert!(policy_of(&served, &url).await.contains("https:"));
    external(&served, false).await;

    assert!(!policy_of(&served, &url).await.contains("https:"));
}

// A Windows window keeps its block until it is made again, whatever the setting says by then.
#[tokio::test]
async fn a_window_that_keeps_its_block_gets_pages_with_no_network() {
    let served = Served::new();
    external(&served, true).await;

    served.protocol.hold(true);
    assert!(!policy_of(&served, &served.page()).await.contains("https:"));
    served.protocol.hold(false);

    assert!(policy_of(&served, &served.page()).await.contains("https:"));
}

#[tokio::test]
async fn the_address_for_a_preview_never_reaches_the_network() {
    let served = Served::new();
    external(&served, true).await;
    let path = Fixture::path("art/page.html");

    let url = served.protocol.preview_url(Fixture::REPO, &path).unwrap();

    let policy = policy_of(&served, &url).await;
    assert!(!policy.contains("https:"), "{policy}");
    assert_ne!(url, served.page());
}

#[test]
fn a_settings_file_from_before_leaves_external_content_off() {
    let settings: AppSettings = serde_json::from_str(
        r#"{"device_name":"PC","show_marks":true,"author_name":null,"author_email":null}"#,
    )
    .unwrap();

    assert!(!settings.external_content);
}

// A request that needs a second blocking thread to finish never does when all of them hold a
// request. The test runtime is the app's runtime here, with two such threads.
#[test]
fn many_requests_at_once_do_not_wait_on_each_other() {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .max_blocking_threads(2)
        .enable_all()
        .build()
        .unwrap();
    tauri::async_runtime::set(runtime.handle().clone());
    let served = Served::new();
    let url = served.page();

    let answered = runtime.block_on(async {
        let requests: Vec<_> = (0..8)
            .map(|_| {
                let protocol = served.protocol.clone();
                let path = url.split_once("localhost").unwrap().1.to_string();
                tokio::task::spawn_blocking(move || {
                    let request = Request::builder()
                        .uri(format!("artifact://localhost{path}"))
                        .body(Vec::new())
                        .unwrap();
                    protocol.serve(&request).status().as_u16()
                })
            })
            .collect();
        tokio::time::timeout(std::time::Duration::from_secs(10), async {
            for request in requests {
                assert_eq!(request.await.unwrap(), 200);
            }
        })
        .await
        .is_ok()
    });

    runtime.shutdown_background();
    assert!(answered, "the requests wait on each other");
}

#[tokio::test]
async fn gives_an_image_of_a_note_that_cannot_run_scripts() {
    let served = Served::new();
    let path = Fixture::path(".attachments/My picture.svg");

    let url = served.protocol.file_url(Fixture::REPO, &path).unwrap();
    let image = served.get(&url).await;

    assert!(url.ends_with("/My%20picture.svg"), "{url}");
    assert_eq!(image.status().as_u16(), 200);
    assert_eq!(Served::header(&image, "content-type"), "image/svg+xml");
    let policy = Served::header(&image, "content-security-policy");
    assert!(policy.starts_with("sandbox;"), "{policy}");
    assert!(!policy.contains("script-src"), "{policy}");
    // The address names one file, not the folder of that file.
    let beside = url.replace("My%20picture.svg", "other.png");
    served.fixture.write(".attachments/other.png", b"png");
    assert_eq!(served.get(&beside).await.status().as_u16(), 404);
}

#[tokio::test]
async fn gives_no_page_address_for_a_hidden_folder_or_another_kind() {
    let served = Served::new();

    for path in [".attachments/page.html", "art/app.js", "note.md"] {
        let url = served
            .protocol
            .page_url(Fixture::REPO, &Fixture::path(path));
        assert!(url.is_err(), "{path}");
    }

    served.fixture.write("Notes/page.html", b"<p>page</p>");
    let beside_a_note = served
        .protocol
        .page_url(Fixture::REPO, &Fixture::path("Notes/page.html"));
    assert!(beside_a_note.is_ok());
}

#[tokio::test]
async fn gives_no_file_address_for_a_file_that_is_not_an_image() {
    let served = Served::new();

    for path in ["note.md", "art/page.html", "art/app.js"] {
        let url = served
            .protocol
            .file_url(Fixture::REPO, &Fixture::path(path));
        assert!(url.is_err(), "{path}");
    }
}

#[tokio::test]
async fn the_copy_page_loads_its_picture_and_nothing_else() {
    let served = Served::new();
    served.fixture.write("art/My picture.png", b"png");
    external(&served, true).await;
    let path = Fixture::path("art/My picture.png");

    let url = served.protocol.copy_url(Fixture::REPO, &path).unwrap();
    let page = served.get(&url).await;

    assert_eq!(page.status().as_u16(), 200);
    assert_eq!(
        Served::header(&page, "content-type"),
        "text/html; charset=utf-8"
    );
    let folder = &url[..url.rfind('/').unwrap() + 1];
    let picture = format!("{folder}My%20picture.png");
    let body = String::from_utf8(page.body().clone()).unwrap();
    assert!(body.contains(&format!("src=\"{picture}\"")), "{body}");
    assert!(body.contains("decoding=\"sync\""), "{body}");
    // The whole picture, and not a cut of it.
    assert!(body.contains("object-fit:contain"), "{body}");
    assert!(body.contains("object-position:center"), "{body}");
    assert!(!body.contains("<script"), "{body}");
    let policy = Served::header(&page, "content-security-policy");
    assert!(policy.starts_with("sandbox;"), "{policy}");
    assert!(!policy.contains("allow-"), "{policy}");
    assert_eq!(sources(policy, "default-src"), ["'none'"]);
    assert_eq!(sources(policy, "img-src"), [picture.as_str()]);
    assert_eq!(sources(policy, "style-src"), ["'unsafe-inline'"]);
    assert_eq!(policy.split(';').count(), 4, "{policy}");

    let image = served.get(&picture).await;
    assert_eq!(image.status().as_u16(), 200);
    assert_eq!(image.body(), b"png");
    let beside = format!("{folder}app.js");
    assert_eq!(served.get(&beside).await.status().as_u16(), 404);
    let note = Fixture::path("note.md");
    assert!(served.protocol.copy_url(Fixture::REPO, &note).is_err());
}

#[tokio::test]
async fn gives_an_image_of_a_hidden_folder_but_not_of_git_or_folium() {
    let served = Served::new();
    served.fixture.write(".github/bed.png", b"png");
    served.fixture.write(".folium/bed.png", b"png");
    fs::create_dir_all(served.fixture.on_disk("x").with_file_name(".git")).unwrap();
    let git = served.fixture.on_disk("x").with_file_name(".git");
    fs::write(git.join("bed.png"), b"png").unwrap();
    #[allow(unused_mut)]
    let mut rows = vec![(".github/bed.png", 200), (".folium/bed.png", 404)];
    #[cfg(windows)]
    {
        let outside = served.fixture.dir.path().join("elsewhere");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("bed.png"), b"png").unwrap();
        for (link, target) in [
            (".github/git", &git),
            (".github/folium", &served.fixture.on_disk(".folium")),
            (".github/out", &outside),
        ] {
            SoilLogger::junction(&served.fixture.on_disk(link), target);
        }
        rows.extend([
            (".github/git/bed.png", 404),
            (".github/folium/bed.png", 404),
            (".github/out/bed.png", 404),
        ]);
    }

    for (path, status) in rows {
        let address = served
            .protocol
            .file_url(Fixture::REPO, &Fixture::path(path))
            .unwrap();
        assert_eq!(
            served.get(&address).await.status().as_u16(),
            status,
            "{path}"
        );
    }
    #[cfg(windows)]
    for link in [".github/git", ".github/folium", ".github/out"] {
        fs::remove_dir(served.fixture.on_disk(link)).unwrap();
    }
}
