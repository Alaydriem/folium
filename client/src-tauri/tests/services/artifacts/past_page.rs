use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use common::structs::{AppSettings, RepoPath, VersionPlace};
use folium_lib::services::artifacts::{ArtifactProtocol, PreviewService};
use git2::build::TreeUpdateBuilder;
use git2::{FileMode, Oid, Repository, Signature};
use tauri::http::{Request, Response};

use super::camera::Camera;
use super::lens::Lens;
use crate::services::files::fixture::Fixture;

// A notebook with git data, and the protocol that serves its old pages.
struct Shed {
    fixture: Fixture,
    git: Repository,
    protocol: Arc<ArtifactProtocol>,
}

impl Shed {
    fn new() -> Self {
        let fixture = Fixture::new();
        let git = Repository::init(&fixture.root).unwrap();
        let protocol = ArtifactProtocol::new_shared(fixture.repos.clone());
        Self {
            fixture,
            git,
            protocol,
        }
    }

    fn blob(&self, path: &'static str, bytes: &[u8]) -> (&'static str, Oid, FileMode) {
        (path, self.git.blob(bytes).unwrap(), FileMode::Blob)
    }

    // One sync that holds exactly these entries. It writes no file of the notebook.
    fn sync(&self, entries: &[(&str, Oid, FileMode)]) -> String {
        let empty = self.git.treebuilder(None).unwrap().write().unwrap();
        let empty = self.git.find_tree(empty).unwrap();
        let mut update = TreeUpdateBuilder::new();
        for (path, id, mode) in entries {
            update.upsert(*path, *id, *mode);
        }
        let tree = update.create_updated(&self.git, &empty).unwrap();
        let tree = self.git.find_tree(tree).unwrap();
        let by = Signature::now("Tester", "tester@example.invalid").unwrap();
        self.git
            .commit(None, &by, &by, "a sync", &tree, &[])
            .unwrap()
            .to_string()
    }

    // A page in a folder with the files around it.
    fn garden(&self) -> String {
        self.sync(&[
            self.blob("art/page.html", b"<h1>old page</h1>"),
            self.blob("art/app.js", b"old()"),
            self.blob("art/deep/dot.png", b"png"),
            self.blob("art/note.md", b"secret"),
            self.blob("art/.hidden/x.js", b"1"),
            self.blob("art/.env.js", b"1"),
            self.blob("outside.js", b"1"),
            self.blob(".attachments/page.html", b"<p>hidden</p>"),
        ])
    }

    fn place(id: &str, path: &str) -> VersionPlace {
        VersionPlace {
            id: id.to_string(),
            path: path.to_string(),
        }
    }

    // The address of the page, as the app gets it to show it.
    fn open(&self, id: &str) -> String {
        let place = Self::place(id, "art/page.html");
        let access = self.protocol.past_access(Fixture::REPO, &place);
        access.expect("access").url
    }

    fn get(&self, url: &str) -> Response<Vec<u8>> {
        let path = url.split_once("localhost").unwrap().1;
        let request = Request::builder()
            .uri(format!("artifact://localhost{path}"))
            .body(Vec::new())
            .unwrap();
        self.protocol.serve(&request)
    }

    // The status of a file beside the page at this address.
    fn status(&self, page: &str, relative: &str) -> u16 {
        let url = format!("{}{relative}", Self::folder(page));
        self.get(&url).status().as_u16()
    }

    fn folder(page: &str) -> &str {
        &page[..page.rfind('/').unwrap() + 1]
    }

    // Every header, with the folder of the address left out of the policy.
    fn headers(&self, url: &str) -> Vec<(String, String)> {
        let response = self.get(url);
        let mut headers: Vec<(String, String)> = response
            .headers()
            .iter()
            .map(|(name, value)| {
                let value = value.to_str().unwrap();
                (
                    name.to_string(),
                    value.replace(Self::folder(url), "FOLDER/"),
                )
            })
            .collect();
        headers.sort();
        headers
    }

    fn policy(&self, url: &str) -> String {
        let response = self.get(url);
        let policy = response.headers().get("content-security-policy").unwrap();
        policy.to_str().unwrap().to_string()
    }

    async fn allow_external(&self) {
        let settings = self.fixture.repos.app_settings().await.unwrap();
        self.fixture
            .repos
            .set_app_settings(AppSettings {
                external_content: true,
                ..settings
            })
            .await
            .unwrap();
    }
}

#[test]
fn gives_the_page_and_its_files_of_that_sync() {
    let shed = Shed::new();
    let old = shed.garden();
    shed.sync(&[shed.blob("art/app.js", b"later()")]);
    shed.fixture.write("art/page.html", b"<h1>new page</h1>");
    shed.fixture.write("art/app.js", b"new()");
    shed.fixture.write("art/only-now.js", b"1");
    let before = shed.fixture.names();

    let page = shed.open(&old);

    assert_eq!(shed.get(&page).body(), b"<h1>old page</h1>");
    let script = shed.get(&format!("{}app.js", Shed::folder(&page)));
    assert_eq!(script.body(), b"old()");
    assert_eq!(shed.status(&page, "deep/dot.png"), 200);
    // A file that the sync does not hold never comes from the disk.
    assert_eq!(shed.status(&page, "only-now.js"), 404);
    assert_eq!(shed.fixture.names(), before);
}

#[test]
fn refuses_a_path_above_the_folder() {
    let shed = Shed::new();
    let page = shed.open(&shed.garden());

    for name in [
        "../outside.js",
        "%2e%2e/outside.js",
        "..%2Foutside.js",
        "..%5Coutside.js",
        "deep/%2E%2E/%2E%2E/outside.js",
        "%2Foutside.js",
        "C:/Windows/win.ini",
        "note.md",
        "",
    ] {
        assert_eq!(shed.status(&page, name), 404, "{name}");
    }
}

#[test]
fn refuses_hidden_names() {
    let shed = Shed::new();
    let id = shed.garden();
    let page = shed.open(&id);

    for name in [".hidden/x.js", ".env.js", "%2Ehidden/x.js"] {
        assert_eq!(shed.status(&page, name), 404, "{name}");
    }
    let hidden = Shed::place(&id, ".attachments/page.html");
    assert!(shed.protocol.past_access(Fixture::REPO, &hidden).is_err());
    assert!(
        shed.protocol
            .past_preview_url(Fixture::REPO, &hidden)
            .is_err()
    );
}

#[test]
fn refuses_a_link_in_the_old_files() {
    let shed = Shed::new();
    shed.fixture.write("secret.js", b"of the disk");
    let first = shed.sync(&[shed.blob("other/secret.js", b"1")]);
    let link = |target: &str| shed.git.blob(target.as_bytes()).unwrap();
    let id = shed.sync(&[
        shed.blob("art/page.html", b"<p>page</p>"),
        shed.blob("art/deep/dot.png", b"png"),
        shed.blob("art/dir.js/x.js", b"1"),
        ("art/link.js", link("../secret.js"), FileMode::Link),
        ("art/out", link("../other"), FileMode::Link),
        ("art/link.html", link("page.html"), FileMode::Link),
        (
            "art/module.js",
            Oid::from_str(&first).unwrap(),
            FileMode::Commit,
        ),
    ]);
    let page = shed.open(&id);

    for name in [
        "link.js",
        "out/secret.js",
        "out",
        "module.js",
        "deep",
        "dir.js",
    ] {
        assert_eq!(shed.status(&page, name), 404, "{name}");
    }
    let linked = Shed::place(&id, "art/link.html");
    assert!(shed.protocol.past_access(Fixture::REPO, &linked).is_err());
}

#[test]
fn refuses_a_file_over_the_size_limit() {
    let shed = Shed::new();
    let limit = 32 * 1024 * 1024;
    let id = shed.sync(&[
        shed.blob("art/page.html", b"<p>page</p>"),
        shed.blob("art/full.js", &vec![b'1'; limit]),
        shed.blob("art/over.js", &vec![b'1'; limit + 1]),
        shed.blob("art/over.html", &vec![b'1'; limit + 1]),
    ]);
    let page = shed.open(&id);

    assert_eq!(shed.status(&page, "full.js"), 200);
    assert_eq!(shed.status(&page, "over.js"), 413);
    // A page that cannot be given does not open, and has no picture.
    let large = Shed::place(&id, "art/over.html");
    assert!(shed.protocol.past_access(Fixture::REPO, &large).is_err());
    let picture = shed.protocol.past_preview_url(Fixture::REPO, &large);
    assert_eq!(picture.unwrap(), None);
}

#[tokio::test]
async fn has_the_policy_of_a_page() {
    let shed = Shed::new();
    let id = shed.garden();
    shed.fixture.write("art/page.html", b"<h1>old page</h1>");
    shed.fixture.write("art/app.js", b"old()");
    let now = RepoPath::new("art/page.html").unwrap();
    let now = shed.protocol.page_url(Fixture::REPO, &now).unwrap();
    let past = shed.open(&id);
    assert_ne!(past, now);

    assert_eq!(shed.headers(&past), shed.headers(&now));
    let script = |url: &str| format!("{}app.js", Shed::folder(url));
    assert_eq!(shed.headers(&script(&past)), shed.headers(&script(&now)));
    assert!(shed.policy(&past).starts_with("sandbox allow-scripts;"));
    assert!(!shed.policy(&past).contains("https:"));

    shed.allow_external().await;

    assert!(shed.policy(&past).contains("https:"));
    let access = shed
        .protocol
        .past_access(Fixture::REPO, &Shed::place(&id, "art/page.html"))
        .unwrap();
    assert!(access.external && !access.ask && !access.restart);
}

#[tokio::test]
async fn a_picture_never_loads_external_content() {
    let shed = Shed::new();
    let id = shed.garden();
    shed.allow_external().await;

    let place = Shed::place(&id, "art/page.html");
    let url = shed.protocol.past_preview_url(Fixture::REPO, &place);
    let url = url.unwrap().unwrap();

    assert_eq!(shed.get(&url).body(), b"<h1>old page</h1>");
    assert!(!shed.policy(&url).contains("https:"));
    assert_ne!(url, shed.open(&id));
}

#[test]
fn an_unknown_sync_or_a_path_that_is_no_page_is_an_error() {
    let shed = Shed::new();
    let id = shed.garden();
    let unknown = "0123456789012345678901234567890123456789";

    for (id, path) in [
        (unknown, "art/page.html"),
        ("not an id", "art/page.html"),
        (id.as_str(), "art/missing.html"),
        (id.as_str(), "art/app.js"),
        (id.as_str(), "../page.html"),
    ] {
        let place = Shed::place(id, path);
        let refused = shed.protocol.past_access(Fixture::REPO, &place);
        assert!(refused.is_err(), "{id} {path}");
    }
    // Only a notebook has syncs.
    let place = Shed::place(&id, "art/page.html");
    assert!(shed.protocol.past_access("outside", &place).is_err());
}

// The pictures of old pages, with a renderer that counts.
struct Album {
    fixture: Fixture,
    camera: Arc<Camera>,
    previews: Arc<PreviewService<Lens>>,
}

impl Album {
    fn new(taken: bool) -> Self {
        let fixture = Fixture::new();
        let camera = Arc::new(Camera::default());
        let folder = fixture.dir.path().join("previews");
        let previews = Arc::new(PreviewService::new(folder, Lens(camera.clone()), taken));
        Self {
            fixture,
            camera,
            previews,
        }
    }

    async fn picture(&self, sync: u32) -> Option<String> {
        let place = Shed::place(&format!("sync{sync}"), "art/page.html");
        let url = format!("url{sync}");
        self.previews.past(Fixture::REPO, &place, &url).await
    }

    fn status(&self, url: &str) -> u16 {
        let path = url.split_once("localhost").unwrap().1;
        let request = Request::builder()
            .uri(format!("artifact://localhost{path}"))
            .body(Vec::new())
            .unwrap();
        self.previews.serve(&request).unwrap().status().as_u16()
    }

    fn taken(&self) -> usize {
        self.camera.taken.load(Ordering::SeqCst)
    }
}

#[tokio::test]
async fn takes_the_picture_of_an_old_page_once() {
    let album = Album::new(true);

    let first = album.picture(1).await.unwrap();

    assert_eq!(album.picture(1).await.unwrap(), first);
    assert_eq!(album.status(&first), 200);
    assert_eq!(album.taken(), 1);
    assert_ne!(album.picture(2).await.unwrap(), first);
}

#[tokio::test]
async fn keeps_at_most_40_old_pictures() {
    let album = Album::new(true);
    let mut urls = Vec::new();
    for sync in 0..40 {
        urls.push(album.picture(sync).await.unwrap());
    }
    assert!(urls.iter().all(|url| album.status(url) == 200));
    // The first one is used again, so the second is now the one used longest ago.
    album.picture(0).await.unwrap();

    let last = album.picture(40).await.unwrap();

    assert_eq!(album.status(&urls[1]), 404);
    assert_eq!(album.status(&urls[0]), 200);
    assert_eq!(album.status(&last), 200);
    let kept = urls.iter().filter(|url| album.status(url) == 200).count();
    assert_eq!(kept, 39);
}

#[tokio::test]
async fn the_sweep_of_the_library_leaves_old_pictures() {
    let album = Album::new(true);
    album.fixture.write("art/page.html", b"now");
    let old = album.picture(1).await.unwrap();
    let path = RepoPath::new("art/page.html").unwrap();
    let file = album.fixture.on_disk("art/page.html");
    let now = album
        .previews
        .preview(Fixture::REPO, &path, &file, "now")
        .await
        .unwrap();

    album.previews.sweep(Fixture::REPO, &[]);

    assert_eq!(album.status(&now), 404);
    assert_eq!(album.status(&old), 200);
    // A notebook that is removed takes them along.
    album.previews.remove("another notebook");
    assert_eq!(album.status(&old), 200);
    album.previews.remove(Fixture::REPO);
    assert_eq!(album.status(&old), 404);
}

#[tokio::test]
async fn a_list_goes_before_an_old_picture_that_waits() {
    let album = Album::new(true);
    album.fixture.write("art/page.html", b"now");
    let path = RepoPath::new("art/page.html").unwrap();
    let file = album.fixture.on_disk("art/page.html");

    // The second one waits its turn before the list asks, and still comes after it.
    let later = |wait: u64| {
        let camera = album.camera.clone();
        async move {
            while camera.open.load(Ordering::SeqCst) == 0 {
                tokio::time::sleep(Duration::from_millis(1)).await;
            }
            tokio::time::sleep(Duration::from_millis(wait)).await;
        }
    };
    let second = async {
        later(0).await;
        album.picture(2).await
    };
    let list = async {
        later(5).await;
        album
            .previews
            .ask(Fixture::REPO, &path, &file, "list")
            .await
    };

    let _ = tokio::join!(album.picture(1), second, list);

    assert_eq!(
        *album.camera.order.lock().unwrap(),
        ["url1", "list", "url2"]
    );
    assert_eq!(album.camera.most.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn no_picture_on_a_platform_that_takes_none() {
    let album = Album::new(false);

    assert_eq!(album.picture(1).await, None);
    assert_eq!(album.taken(), 0);
}
