use std::env;
use std::fmt::Write;
use std::fs::{self, File};
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use common::request::SearchRequest;
use common::structs::{AppEvent, ChangeSource, RepoChanged};
use common::structs::{SearchField, SearchKind};
use folium_lib::services::graph::GraphService;
use folium_lib::services::links::LinkService;
use folium_lib::services::read_notes::ReadNotes;
use folium_lib::services::search::SearchService;

use super::links_fixture::LinksFixture;
use crate::services::files::fixture::Fixture;

// Measures the answers from links, search and graph on a made set, through the services only.
struct Numbers {
    fixture: LinksFixture,
    report: String,
}

impl Numbers {
    const NOTES: usize = 5000;
    const PARTS: [&'static str; 24] = [
        "ba", "cor", "din", "el", "far", "gu", "hil", "is", "jo", "kem", "lun", "mor", "né", "ost",
        "pra", "qui", "ros", "sta", "tum", "ur", "vel", "wen", "yx", "zan",
    ];

    // Plain words from a fixed row of numbers, so that each run reads the same text.
    fn text(seed: usize, bytes: usize) -> String {
        let mut state = seed as u64 + 1;
        let mut text = format!("# Note {seed}\n\n");
        let mut words = 0;
        while text.len() < bytes {
            state = state
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            let pick = (state >> 33) as usize;
            for step in 0..2 + pick % 2 {
                text.push_str(Self::PARTS[(pick >> (4 + step * 6)) % Self::PARTS.len()]);
            }
            words += 1;
            text.push_str(match words % 60 {
                0 => ".\n\n",
                12 | 24 | 36 | 48 => ". ",
                _ => " ",
            });
        }
        text.push('\n');
        for step in 1..=7 {
            let other = (seed * 7 + step * 131) % Self::NOTES;
            writeln!(text, "See [[note {other}]] too.").unwrap();
        }
        text
    }

    fn new(bytes: usize) -> Self {
        let fixture = LinksFixture::new(&[]);
        let old = SystemTime::now() - Duration::from_secs(3600);
        for number in 0..Self::NOTES {
            let path = format!("folder {}/note {number}.md", number % 50);
            fixture
                .base
                .write(&path, Self::text(number, bytes).as_bytes());
            let file = File::options()
                .write(true)
                .open(fixture.base.on_disk(&path))
                .unwrap();
            file.set_modified(old).unwrap();
        }
        let report = format!(
            "{} notes of {bytes} bytes, {} MB\n",
            Self::NOTES,
            Self::NOTES * bytes / 1_000_000
        );
        Self { fixture, report }
    }

    fn line(&mut self, name: &str, time: Duration) {
        writeln!(self.report, "{name}: {:.1} ms", time.as_secs_f64() * 1e3).unwrap();
    }

    fn memory(&mut self, name: &str) {
        let ask = format!(
            "$p = Get-Process -Id {}; '{{0:n0}} MB private, {{1:n0}} MB working set, {{2:n0}} MB peak' -f \
             ($p.PrivateMemorySize64/1MB), ($p.WorkingSet64/1MB), ($p.PeakWorkingSet64/1MB)",
            std::process::id()
        );
        let said = Command::new("pwsh")
            .args(["-NoProfile", "-Command", &ask])
            .output()
            .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
            .unwrap_or_default();
        writeln!(self.report, "memory {name}: {said}").unwrap();
    }

    fn links(&self) -> Arc<LinkService> {
        let base = &self.fixture.base;
        LinkService::new_shared(
            base.repos.clone(),
            base.files.clone(),
            base.events.clone(),
            base.shutdown.clone(),
            self.fixture.storage.clone(),
            base.data.clone(),
            ReadNotes::new_shared(
                base.repos.clone(),
                base.events.clone(),
                base.data.clone(),
                base.shutdown.clone(),
            ),
        )
    }

    async fn ask(links: &LinkService) -> Duration {
        let started = Instant::now();
        let path = Fixture::path("folder 1/note 1.md");
        let found = links.note_links(Fixture::REPO, path).await.unwrap();
        assert_eq!(found.outgoing.len(), 7);
        started.elapsed()
    }

    async fn searches(&mut self, search: &SearchService, when: &str) {
        for query in [
            "note 4321",
            "belurmor",
            "ros",
            "qu",
            "e",
            "nothing like this",
        ] {
            let mut times = Vec::new();
            let mut hits = 0;
            for _ in 0..5 {
                let started = Instant::now();
                let request = SearchRequest {
                    query: query.to_string(),
                    repo_ids: vec![Fixture::REPO.to_string()],
                    folder: None,
                    kinds: SearchKind::files(),
                    fields: SearchField::all(),
                    from_path: None,
                    limit: 0,
                    moving: Vec::new(),
                };
                let response = search.search(request).await.unwrap();
                times.push(started.elapsed());
                hits = response.matches;
            }
            times.sort();
            self.line(
                &format!("search {when} \"{query}\", {hits} matches"),
                times[2],
            );
        }
    }

    // Until every note is in the search index.
    async fn filled(links: &LinkService) -> Duration {
        let started = Instant::now();
        while links
            .index()
            .index(Fixture::REPO)
            .await
            .unwrap()
            .text_waiting()
            > 0
        {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        started.elapsed()
    }

    // The slowest of many questions that are asked while the text is taken in.
    async fn slowest(&mut self, links: &LinkService) {
        let mut slowest = Duration::ZERO;
        for _ in 0..100 {
            slowest = slowest.max(Self::ask(links).await);
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        self.line(
            "slowest of 100 link questions while the text is taken in",
            slowest,
        );
    }

    async fn run(mut self, name: &str) {
        self.memory("before the first build");
        let links = self.links();
        let time = Self::ask(&links).await;
        self.line("first build", time);
        self.memory("after the first build");
        let time = Self::ask(&links).await;
        self.line("links of one note", time);
        self.slowest(&links).await;

        let search = SearchService::new(
            self.fixture.base.repos.clone(),
            links.clone(),
            self.fixture.base.files.clone(),
        );
        self.searches(&search, "while the text is taken in").await;
        let time = Self::filled(&links).await;
        self.line("rest of the time to take in the text", time);
        self.searches(&search, "after that").await;

        let graph = GraphService::new(
            self.fixture.base.repos.clone(),
            links.clone(),
            self.fixture.base.events.clone(),
        );
        let started = Instant::now();
        let lines = graph.data(Fixture::REPO).await.unwrap().edges.len();
        self.line(&format!("graph, {lines} lines"), started.elapsed());

        let changed = "folder 1/note 1.md".to_string();
        let text = Self::text(1, 3000);
        self.fixture.base.write(&changed, text.as_bytes());
        self.fixture
            .base
            .events
            .publish(AppEvent::RepoChanged(RepoChanged {
                repo_id: Fixture::REPO.to_string(),
                paths: vec![changed],
                source: ChangeSource::Outside,
            }));
        let time = Self::ask(&links).await;
        self.line("one changed note", time);

        self.fixture.base.events.publish(AppEvent::Resumed);
        let time = Self::ask(&links).await;
        self.line("resume", time);
        Self::filled(&links).await;
        self.memory("after all questions");

        let folder = self.fixture.base.repos.cache_dir().join("index");
        let bytes: u64 = fs::read_dir(folder)
            .unwrap()
            .map(|file| file.unwrap().metadata().unwrap().len())
            .sum();
        writeln!(self.report, "database: {} MB", bytes / 1_000_000).unwrap();

        drop((links, search, graph));
        tokio::time::sleep(Duration::from_millis(500)).await;
        let links = self.links();
        let time = Self::ask(&links).await;
        self.line("second start", time);

        println!("{}", self.report);
        if let Some(folder) = env::var_os("FOLIUM_PROOF_DIR") {
            fs::write(PathBuf::from(folder).join(name), &self.report).unwrap();
        }
    }
}

#[tokio::test]
#[ignore = "measures a release build; run it by hand"]
async fn numbers_of_five_thousand_small_notes() {
    // The numbers are for a release build.
    if !cfg!(debug_assertions) {
        Numbers::new(3_000).run("small.txt").await;
    }
}

#[tokio::test]
#[ignore = "measures a release build; run it by hand"]
async fn numbers_of_a_hundred_megabytes() {
    if !cfg!(debug_assertions) {
        Numbers::new(20_000).run("large.txt").await;
    }
}
