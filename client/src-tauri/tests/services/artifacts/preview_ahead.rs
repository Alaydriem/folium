use std::fs::File;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, SystemTime};

use common::structs::{AppEvent, ChangeSource, PreviewTaken, RepoChanged};
use folium_lib::services::artifacts::{ArtifactProtocol, PreviewAhead, PreviewService};
use tokio::sync::broadcast::Receiver;

use super::camera::Camera;
use super::lens::Lens;
use crate::services::files::fixture::Fixture;

struct Ahead {
    fixture: Fixture,
    camera: Arc<Camera>,
    previews: Arc<PreviewService<Lens>>,
    events: Receiver<AppEvent>,
}

impl Ahead {
    // Pages by path, each with its age: a larger number changed later.
    fn new(pages: &[(&str, u64)]) -> Self {
        let fixture = Fixture::new();
        let camera = Arc::new(Camera::default());
        let folder = fixture.dir.path().join("previews");
        let previews = Arc::new(PreviewService::new(folder, Lens(camera.clone()), true));
        let events = fixture.events.subscribe();
        let ahead = Self {
            fixture,
            camera,
            previews,
            events,
        };
        for (path, age) in pages {
            ahead.write(path, *age);
        }
        ahead
    }

    fn start(&self) {
        let repos = self.fixture.repos.clone();
        let ahead = PreviewAhead::new(
            repos.clone(),
            ArtifactProtocol::new_shared(repos),
            self.previews.clone(),
            self.fixture.events.clone(),
            self.fixture.shutdown.clone(),
        );
        tokio::spawn(ahead.run());
    }

    fn write(&self, path: &str, age: u64) {
        self.fixture
            .write(path, format!("<h1>{path} {age}</h1>").as_bytes());
        let file = File::options()
            .write(true)
            .open(self.fixture.on_disk(path))
            .unwrap();
        file.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(1_000 + age))
            .unwrap();
    }

    fn changed(&self, paths: &[&str]) {
        self.fixture
            .events
            .publish(AppEvent::RepoChanged(RepoChanged {
                repo_id: Fixture::REPO.to_string(),
                paths: paths.iter().map(|path| path.to_string()).collect(),
                source: ChangeSource::Outside,
            }));
    }

    fn resumed(&self) {
        self.fixture.events.publish(AppEvent::Resumed);
    }

    // The next picture that is told of, within a minute.
    async fn next(&mut self) -> Option<PreviewTaken> {
        let told = async {
            loop {
                if let Ok(AppEvent::PreviewTaken(taken)) = self.events.recv().await {
                    return taken;
                }
            }
        };
        tokio::time::timeout(Duration::from_secs(60), told)
            .await
            .ok()
    }

    async fn paths(&mut self, count: usize) -> Vec<String> {
        let mut paths = Vec::new();
        for _ in 0..count {
            paths.push(self.next().await.expect("no picture").path);
        }
        paths
    }

    async fn wait(seconds: u64) {
        tokio::time::sleep(Duration::from_secs(seconds)).await;
    }

    fn renders(&self) -> usize {
        self.camera.taken.load(Ordering::SeqCst)
    }
}

#[tokio::test(start_paused = true)]
async fn takes_every_missing_picture_one_at_a_time() {
    let mut ahead = Ahead::new(&[("old.html", 1), ("art/new.html", 3), ("middle.html", 2)]);
    ahead.fixture.write("note.md", b"a note");
    let began = tokio::time::Instant::now();
    ahead.start();

    let first = ahead.next().await.expect("no picture");
    assert!(began.elapsed() >= Duration::from_secs(5));
    assert_eq!(first.path, "art/new.html");
    assert_eq!(first.repo_id, Fixture::REPO);
    assert_eq!(first.modified_ms, 1_003_000);
    assert!(first.address.unwrap().contains("/preview/"));
    let second = tokio::time::Instant::now();
    assert_eq!(ahead.paths(2).await, ["middle.html", "old.html"]);

    assert!(second.elapsed() >= Duration::from_secs(2));
    assert_eq!(ahead.camera.most.load(Ordering::SeqCst), 1);
    assert_eq!(ahead.renders(), 3);
}

#[tokio::test(start_paused = true)]
async fn takes_a_changed_page_again_and_no_other() {
    let mut ahead = Ahead::new(&[("one.html", 1), ("two.html", 2)]);
    ahead.start();
    ahead.paths(2).await;

    ahead.write("one.html", 9);
    ahead.changed(&["one.html"]);

    assert_eq!(ahead.paths(1).await, ["one.html"]);
    assert_eq!(ahead.next().await, None);
    assert_eq!(ahead.renders(), 3);
}

#[tokio::test(start_paused = true)]
async fn takes_nothing_while_the_app_is_away_and_goes_on_when_it_is_back() {
    let mut ahead = Ahead::new(&[("one.html", 1), ("two.html", 2)]);
    ahead.camera.away.store(true, Ordering::SeqCst);
    ahead.start();
    ahead.changed(&["one.html"]);
    assert_eq!(ahead.next().await, None);
    assert_eq!(ahead.renders(), 0);

    ahead.camera.away.store(false, Ordering::SeqCst);
    ahead.resumed();

    assert_eq!(ahead.paths(2).await, ["two.html", "one.html"]);
}

#[tokio::test(start_paused = true)]
async fn many_changes_in_a_row_make_one_round() {
    let ahead = Ahead::new(&[("one.html", 1)]);
    // Each round tries a lost page once, so the renders count the rounds.
    ahead.camera.lost.store(true, Ordering::SeqCst);
    ahead.start();
    Ahead::wait(20).await;
    assert_eq!(ahead.renders(), 1);

    ahead.changed(&["note.md"]);
    Ahead::wait(20).await;
    assert_eq!(ahead.renders(), 1);

    for _ in 0..5 {
        ahead.changed(&["one.html"]);
        Ahead::wait(2).await;
    }
    assert_eq!(ahead.renders(), 1);
    Ahead::wait(20).await;

    assert_eq!(ahead.renders(), 2);
}

#[tokio::test(start_paused = true)]
async fn a_page_that_fails_does_not_stop_the_next() {
    let mut ahead = Ahead::new(&[("bad.html", 2), ("good.html", 1)]);
    *ahead.camera.breaks.lock().unwrap() = "bad.html".to_string();
    ahead.start();

    assert_eq!(ahead.paths(1).await, ["good.html"]);
    assert_eq!(ahead.renders(), 2);
}

#[tokio::test(start_paused = true)]
async fn a_lost_picture_is_tried_in_the_next_rounds_and_no_more_than_three_times() {
    let ahead = Ahead::new(&[("one.html", 1)]);
    ahead.camera.lost.store(true, Ordering::SeqCst);
    ahead.start();
    Ahead::wait(20).await;
    for round in 2..=5 {
        Ahead::wait(300).await;
        ahead.resumed();
        Ahead::wait(20).await;
        assert_eq!(ahead.renders(), round.min(3));
    }
}

#[tokio::test(start_paused = true)]
async fn a_page_that_the_list_asks_for_goes_before_the_rest_of_the_round() {
    let mut ahead = Ahead::new(&[("a.html", 4), ("b.html", 3), ("c.html", 2), ("d.html", 1)]);
    ahead.start();
    assert_eq!(ahead.paths(1).await, ["a.html"]);

    // The list asks for one page after the other, as fast as each is answered.
    for path in ["d.html", "c.html"] {
        let repo_path = Fixture::path(path);
        let file = ahead.fixture.on_disk(path);
        let asked = ahead
            .previews
            .ask(Fixture::REPO, &repo_path, &file, path)
            .await;
        assert!(asked.is_some());
    }
    assert_eq!(ahead.paths(1).await, ["b.html"]);

    let order = ahead.camera.order.lock().unwrap().clone();
    assert_eq!(order.len(), 4);
    assert!(
        order[1].ends_with("d.html") && order[2].ends_with("c.html"),
        "{order:?}"
    );
}

#[tokio::test(start_paused = true)]
async fn takes_a_copy_of_a_large_picture_ahead() {
    let mut ahead = Ahead::new(&[]);
    ahead.start();
    Ahead::wait(20).await;
    let mut bytes = b"\x89PNG\r\n\x1a\n".to_vec();
    bytes.resize(200 * 1024 + 1, 0);
    ahead.fixture.write("large.png", &bytes);
    ahead.fixture.write("small.png", b"\x89PNG");

    ahead.changed(&["large.png", "small.png"]);
    let taken = ahead.next().await.expect("no picture");

    assert_eq!(taken.path, "large.png");
    assert!(taken.address.unwrap().contains("/preview/"));
    assert!(ahead.camera.order.lock().unwrap()[0].ends_with("/folium-copy.html"));
    assert_eq!(ahead.next().await, None);

    // One that cannot be copied is told of with no address.
    bytes.push(1);
    ahead.fixture.write("broken.png", &bytes);
    ahead.camera.broken.store(true, Ordering::SeqCst);
    ahead.changed(&["broken.png"]);
    let taken = ahead.next().await.expect("no picture");
    assert_eq!(taken.path, "broken.png");
    assert_eq!(taken.address, None);
}

#[tokio::test(start_paused = true)]
async fn a_return_starts_a_round_only_after_five_minutes_or_a_change() {
    let mut ahead = Ahead::new(&[("one.html", 1)]);
    ahead.start();
    assert_eq!(ahead.paths(1).await, ["one.html"]);

    // A file that no event told of, so only a full round finds it.
    ahead.write("two.html", 2);
    ahead.resumed();
    assert_eq!(ahead.next().await, None);

    Ahead::wait(300).await;
    ahead.resumed();
    assert_eq!(ahead.paths(1).await, ["two.html"]);

    // A change while the app is away is taken at the return.
    ahead.camera.away.store(true, Ordering::SeqCst);
    ahead.write("three.html", 3);
    ahead.changed(&["three.html"]);
    Ahead::wait(20).await;
    ahead.camera.away.store(false, Ordering::SeqCst);
    ahead.resumed();
    assert_eq!(ahead.paths(1).await, ["three.html"]);
}

#[tokio::test(start_paused = true)]
async fn a_removed_repo_leaves_the_round_and_loses_its_pictures() {
    let mut ahead = Ahead::new(&[("one.html", 2), ("two.html", 1)]);
    ahead.start();
    assert_eq!(ahead.paths(1).await, ["one.html"]);

    ahead.fixture.events.publish(AppEvent::RepoRemoved {
        repo_id: Fixture::REPO.to_string(),
    });

    assert_eq!(ahead.next().await, None);
    assert_eq!(ahead.renders(), 1);
    let kept = std::fs::read_dir(ahead.fixture.dir.path().join("previews"))
        .unwrap()
        .count();
    assert_eq!(kept, 0);
}

// The system removes pictures of the cache when space is short.
#[tokio::test(start_paused = true)]
async fn a_picture_that_was_removed_is_made_again_only_when_a_list_asks() {
    let mut ahead = Ahead::new(&[("one.html", 2), ("two.html", 1)]);
    ahead.start();
    ahead.paths(2).await;
    let folder = ahead.fixture.dir.path().join("previews");

    std::fs::remove_dir_all(&folder).unwrap();
    ahead.changed(&["one.html"]);
    Ahead::wait(20).await;
    Ahead::wait(300).await;
    ahead.resumed();
    Ahead::wait(20).await;
    assert_eq!(ahead.renders(), 2);

    let path = Fixture::path("one.html");
    let file = ahead.fixture.on_disk("one.html");
    let asked = ahead
        .previews
        .ask(Fixture::REPO, &path, &file, "one.html")
        .await;
    assert!(asked.is_some());
    assert_eq!(ahead.renders(), 3);

    // A file that changed is taken ahead as before.
    ahead.write("two.html", 9);
    ahead.changed(&["two.html"]);
    Ahead::wait(20).await;
    assert_eq!(ahead.renders(), 4);
}
