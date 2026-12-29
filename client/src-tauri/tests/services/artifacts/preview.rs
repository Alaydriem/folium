use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use common::structs::{EntryKind, RepoPath};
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
async fn a_lost_renderer_is_tried_again() {
    let library = Library::new(true);
    library.camera.lost.store(true, Ordering::SeqCst);
    assert_eq!(library.preview("art/page.html").await, None);

    library.camera.lost.store(false, Ordering::SeqCst);

    assert!(library.preview("art/page.html").await.is_some());
    assert_eq!(library.taken(), 2);
}

#[tokio::test]
async fn gives_a_page_up_after_three_lost_renderers_until_its_file_changes() {
    let library = Library::new(true);
    library.camera.lost.store(true, Ordering::SeqCst);
    for _ in 0..5 {
        assert_eq!(library.preview("art/page.html").await, None);
    }
    assert_eq!(library.taken(), 3);

    library.camera.lost.store(false, Ordering::SeqCst);
    assert_eq!(library.preview("art/page.html").await, None);
    library
        .fixture
        .write("art/page.html", b"<h1>two, longer</h1>");

    assert!(library.preview("art/page.html").await.is_some());
}

#[tokio::test]
async fn a_picture_that_worked_clears_the_count_of_lost_renderers() {
    let library = Library::new(true);
    for _ in 0..2 {
        library.camera.lost.store(true, Ordering::SeqCst);
        assert_eq!(library.preview("art/page.html").await, None);
        assert_eq!(library.preview("art/page.html").await, None);

        library.camera.lost.store(false, Ordering::SeqCst);
        assert!(library.preview("art/page.html").await.is_some());
        // The picture is taken away, so that the same file is pictured again.
        library.previews.sweep(Fixture::REPO, &[]);
    }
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

impl Library {
    // A file that starts as a PNG does, with this many bytes.
    fn picture(&self, path: &str, size: usize) {
        let mut bytes = b"\x89PNG\r\n\x1a\n".to_vec();
        bytes.resize(size, 0);
        self.fixture.write(path, &bytes);
    }

    fn shown(&self, path: &str) -> (Option<String>, bool) {
        let file = self.fixture.on_disk(path);
        let path = RepoPath::new(path).unwrap();
        let own = Some("own".to_string());
        self.previews.shown(Fixture::REPO, &path, &file, own)
    }

    fn gave_up(&self, path: &str) -> bool {
        let file = self.fixture.on_disk(path);
        let path = RepoPath::new(path).unwrap();
        self.previews.gave_up(Fixture::REPO, &path, &file)
    }

    fn pictured(&self, kind: EntryKind, path: &str) -> bool {
        self.previews.pictured(kind, &self.fixture.on_disk(path))
    }
}

// The largest picture that is shown as it is.
const SMALL: usize = 200 * 1024;

#[tokio::test]
async fn a_picture_over_200_kb_gets_a_small_copy() {
    let library = Library::new(true);
    library.picture("art/big.png", SMALL + 1);
    assert_eq!(library.shown("art/big.png"), (None, true));
    assert!(library.pictured(EntryKind::Image, "art/big.png"));

    let copy = library.preview("art/big.png").await.unwrap();

    assert!(copy.contains("/preview/"), "{copy}");
    assert_eq!(library.shown("art/big.png"), (Some(copy.clone()), false));
    assert!(!library.gave_up("art/big.png"));
}

#[tokio::test]
async fn a_smaller_picture_is_its_own_preview() {
    let library = Library::new(true);
    library.picture("art/small.png", SMALL);

    assert_eq!(
        library.shown("art/small.png"),
        (Some("own".to_string()), false)
    );
    assert!(!library.pictured(EntryKind::Image, "art/small.png"));
    assert!(library.pictured(EntryKind::Artifact, "art/page.html"));

    // Nor is there a copy where no picture is taken.
    let other = Library::new(false);
    other.picture("art/big.png", SMALL + 1);
    assert_eq!(other.shown("art/big.png"), (Some("own".to_string()), false));
}

#[tokio::test]
async fn a_large_picture_whose_copy_failed_gives_no_address() {
    let library = Library::new(true);
    library.picture("art/big.png", SMALL + 1);
    // Not tried yet, so the card waits.
    library.camera.away.store(true, Ordering::SeqCst);
    assert_eq!(library.preview("art/big.png").await, None);
    assert!(!library.gave_up("art/big.png"));
    assert_eq!(library.shown("art/big.png"), (None, true));
    library.camera.away.store(false, Ordering::SeqCst);

    library.camera.broken.store(true, Ordering::SeqCst);
    assert_eq!(library.preview("art/big.png").await, None);

    assert!(library.gave_up("art/big.png"));
    assert_eq!(library.shown("art/big.png"), (None, false));
}

#[tokio::test]
async fn a_large_file_that_is_no_picture_is_not_rendered() {
    let library = Library::new(true);
    library
        .fixture
        .write("art/text.png", &vec![b'a'; SMALL + 1]);
    library.fixture.write("art/short.png", b"a");

    assert_eq!(library.preview("art/text.png").await, None);

    assert_eq!(library.taken(), 0);
    assert!(library.gave_up("art/text.png"));
    assert_eq!(library.shown("art/text.png"), (None, false));
    let own = Some("own".to_string());
    assert_eq!(library.shown("art/short.png"), (own, false));
}

#[tokio::test]
async fn a_list_reads_the_folder_once_and_opens_no_large_file() {
    let library = Library::new(true);
    let pages: Vec<String> = (0..40).map(|at| format!("art/page{at}.html")).collect();
    let pictures = ["art/one.png", "art/two.png", "art/three.png"];
    for page in &pages {
        library.fixture.write(page, page.as_bytes());
        library.preview(page).await.unwrap();
    }
    for picture in pictures {
        library.picture(picture, SMALL + 1);
        library.preview(picture).await.unwrap();
    }
    // As after a start of the app, with what is kept on disk and nothing in memory.
    let folder = library.fixture.dir.path().join("previews");
    let after = Library {
        previews: Arc::new(PreviewService::new(
            folder,
            Lens(library.camera.clone()),
            true,
        )),
        ..library
    };
    // No other handle can open a large file while these are held.
    #[cfg(windows)]
    let _held: Vec<std::fs::File> = pictures
        .iter()
        .map(|picture| {
            use std::os::windows::fs::OpenOptionsExt;
            std::fs::OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(after.fixture.on_disk(picture))
                .unwrap()
        })
        .collect();

    let all: Vec<RepoPath> = pages
        .iter()
        .map(String::as_str)
        .chain(pictures)
        .map(|path| RepoPath::new(path).unwrap())
        .collect();
    assert!(after.pictured(EntryKind::Image, "art/one.png"));
    after.previews.sweep(Fixture::REPO, &all);
    for page in &pages {
        assert!(after.cached(page).is_some(), "{page}");
    }
    for picture in pictures {
        let (copy, waits) = after.shown(picture);
        assert!(
            copy.is_some_and(|copy| copy.contains("/preview/")),
            "{picture}"
        );
        assert!(!waits);
    }

    assert!(after.previews.folder_reads() <= 1);
}

#[tokio::test]
async fn a_picture_of_a_file_that_changed_meanwhile_is_not_kept() {
    let library = Library::new(true);
    let file = library.fixture.on_disk("art/page.html");
    *library.camera.rewrites.lock().unwrap() = Some(file);

    assert_eq!(library.preview("art/page.html").await, None);

    assert!(!library.gave_up("art/page.html"));
    let kept = std::fs::read_dir(library.fixture.dir.path().join("previews"))
        .map_or(0, |entries| entries.count());
    assert_eq!(kept, 0);
    assert!(library.preview("art/page.html").await.is_some());
}

#[tokio::test(start_paused = true)]
async fn a_kept_picture_does_not_wait_for_the_one_being_taken() {
    let library = Library::new(true);
    library.fixture.write("art/other.html", b"other");
    let kept = library.preview("art/page.html").await.unwrap();
    library.camera.hung.store(true, Ordering::SeqCst);

    let answer = tokio::select! {
        biased;
        _ = library.preview("art/other.html") => None,
        answer = library.preview("art/page.html") => answer,
    };

    assert_eq!(answer, Some(kept));
}

#[tokio::test(start_paused = true)]
async fn a_list_that_stops_waiting_leaves_no_ask_behind() {
    let library = Library::new(true);
    library.camera.hung.store(true, Ordering::SeqCst);
    let file = library.fixture.on_disk("art/page.html");
    let path = RepoPath::new("art/page.html").unwrap();
    let ask = library.previews.ask(Fixture::REPO, &path, &file, "url");
    assert!(
        tokio::time::timeout(Duration::from_secs(1), ask)
            .await
            .is_err()
    );

    let quiet = library.previews.quiet(Duration::from_secs(1));

    tokio::time::timeout(Duration::from_secs(5), quiet)
        .await
        .expect("an ask was left behind");
}

#[tokio::test]
async fn the_sweep_keeps_the_copies_of_pictures_that_are_there() {
    let library = Library::new(true);
    library.picture("art/kept.png", SMALL + 1);
    library.picture("art/gone.png", SMALL + 2);
    let kept = library.preview("art/kept.png").await.unwrap();
    let gone = library.preview("art/gone.png").await.unwrap();

    std::fs::remove_file(library.fixture.on_disk("art/gone.png")).unwrap();
    let there: Vec<RepoPath> = [(EntryKind::Image, "art/kept.png")]
        .into_iter()
        .filter(|(kind, path)| library.pictured(*kind, path))
        .map(|(_, path)| RepoPath::new(path).unwrap())
        .collect();
    library.previews.sweep(Fixture::REPO, &there);

    assert_eq!(library.get(&kept).unwrap().0, 200);
    assert_eq!(library.get(&gone).unwrap().0, 404);
}

#[tokio::test]
async fn a_kept_picture_can_be_cached_for_ever_and_a_refusal_cannot() {
    let library = Library::new(true);
    let url = library.preview("art/page.html").await.unwrap();
    let cache = |url: &str| {
        let path = url.split_once("localhost").unwrap().1;
        let request = Request::builder()
            .uri(format!("artifact://localhost{path}"))
            .body(Vec::new())
            .unwrap();
        let response = library.previews.serve(&request).unwrap();
        response.headers()["cache-control"]
            .to_str()
            .unwrap()
            .to_string()
    };

    assert_eq!(cache(&url), "max-age=31536000, immutable");
    assert_eq!(cache(&url.replace(".jpg", ".png")), "no-store");
}
