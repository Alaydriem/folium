use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use common::structs::RepoPath;
use folium_lib::services::artifacts::PreviewService;
use tauri::http::Request;

use super::camera::Camera;
use super::lens::Lens;
use crate::services::files::fixture::Fixture;

struct Library {
    fixture: Fixture,
    camera: Arc<Camera>,
    previews: Arc<PreviewService<Lens>>,
}

impl Library {
    fn new(taken: bool) -> Self {
        let fixture = Fixture::new();
        fixture.write("art/page.html", b"<h1>one</h1>");
        let camera = Arc::new(Camera::default());
        let folder = fixture.dir.path().join("previews");
        let previews = Arc::new(PreviewService::new(folder, Lens(camera.clone()), taken));
        Self {
            fixture,
            camera,
            previews,
        }
    }

    async fn preview(&self, path: &str) -> Option<String> {
        let file = self.fixture.on_disk(path);
        let path = RepoPath::new(path).unwrap();
        self.previews
            .preview(Fixture::REPO, &path, &file, "url")
            .await
    }

    fn cached(&self, path: &str) -> Option<String> {
        let file = self.fixture.on_disk(path);
        let path = RepoPath::new(path).unwrap();
        self.previews.cached(Fixture::REPO, &path, &file)
    }

    fn taken(&self) -> usize {
        self.camera.taken.load(Ordering::SeqCst)
    }

    fn get(&self, url: &str) -> Option<(u16, Vec<u8>, String)> {
        let path = url.split_once("localhost").unwrap().1;
        let request = Request::builder()
            .uri(format!("artifact://localhost{path}"))
            .body(Vec::new())
            .unwrap();
        let response = self.previews.serve(&request)?;
        let policy = response.headers().get("content-security-policy");
        let policy = policy
            .map_or("", |value| value.to_str().unwrap())
            .to_string();
        Some((response.status().as_u16(), response.into_body(), policy))
    }
}

#[tokio::test]
async fn takes_the_picture_once_and_again_when_the_file_changes() {
    let library = Library::new(true);
    assert_eq!(library.cached("art/page.html"), None);

    let first = library.preview("art/page.html").await.unwrap();
    assert_eq!(library.preview("art/page.html").await.unwrap(), first);
    assert_eq!(library.cached("art/page.html"), Some(first.clone()));
    assert_eq!(library.taken(), 1);

    library
        .fixture
        .write("art/page.html", b"<h1>two, longer</h1>");
    assert_eq!(library.cached("art/page.html"), None);
    let second = library.preview("art/page.html").await.unwrap();

    assert_ne!(first, second);
    assert_eq!(library.taken(), 2);
    // The old picture is gone.
    assert_eq!(library.get(&first).unwrap().0, 404);
}

#[tokio::test]
async fn the_address_gives_the_picture_and_nothing_else() {
    let library = Library::new(true);

    let url = library.preview("art/page.html").await.unwrap();
    let (status, body, policy) = library.get(&url).unwrap();

    assert_eq!(status, 200);
    assert_eq!(body, b"picture of url");
    assert!(policy.starts_with("sandbox;"), "{policy}");
    let origin = url.split_once("/preview/").unwrap().0;
    for bad in ["/preview/..%2Frepos.json", "/preview/x.jpg", "/preview/"] {
        assert_eq!(library.get(&format!("{origin}{bad}")).unwrap().0, 404);
    }
    assert!(library.get(&format!("{origin}/abc/page.html")).is_none());
}

#[tokio::test]
async fn takes_one_picture_at_a_time() {
    let library = Library::new(true);
    library.fixture.write("art/other.html", b"other");

    let _ = tokio::join!(
        library.preview("art/page.html"),
        library.preview("art/other.html")
    );

    assert_eq!(library.camera.most.load(Ordering::SeqCst), 1);
    assert_eq!(library.taken(), 2);
}

#[tokio::test]
async fn runs_no_page_on_a_platform_that_takes_no_picture() {
    let library = Library::new(false);

    assert_eq!(library.preview("art/page.html").await, None);
    assert_eq!(library.taken(), 0);
}

#[tokio::test]
async fn a_failure_gives_nothing_and_is_not_tried_again_for_the_same_file() {
    let library = Library::new(true);
    library.camera.broken.store(true, Ordering::SeqCst);

    assert_eq!(library.preview("art/page.html").await, None);
    assert_eq!(library.preview("art/page.html").await, None);

    assert_eq!(library.taken(), 1);
}

#[tokio::test]
async fn takes_nothing_in_the_background_and_takes_it_later() {
    let library = Library::new(true);
    library.camera.away.store(true, Ordering::SeqCst);
    assert_eq!(library.preview("art/page.html").await, None);
    assert_eq!(library.taken(), 0);

    library.camera.away.store(false, Ordering::SeqCst);

    assert!(library.preview("art/page.html").await.is_some());
}

#[tokio::test]
async fn removes_the_pictures_of_pages_that_are_gone() {
    let library = Library::new(true);
    library.fixture.write("art/other.html", b"other");
    let gone = library.preview("art/page.html").await.unwrap();
    let kept = library.preview("art/other.html").await.unwrap();

    library.previews.sweep("another repo", &[]);
    assert_eq!(library.get(&gone).unwrap().0, 200);
    let pages = [RepoPath::new("art/other.html").unwrap()];
    library.previews.sweep(Fixture::REPO, &pages);

    assert_eq!(library.get(&gone).unwrap().0, 404);
    assert_eq!(library.get(&kept).unwrap().0, 200);
}

#[tokio::test(start_paused = true)]
async fn gives_up_after_30_seconds_on_a_renderer_that_never_answers() {
    let library = Library::new(true);
    library.camera.hung.store(true, Ordering::SeqCst);

    let answer = tokio::time::timeout(Duration::from_secs(60), library.preview("art/page.html"));

    assert_eq!(answer.await.expect("no answer in 60 s"), None);
}
