use std::env;
use std::fmt::Write;
use std::fs;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use common::request::SearchRequest;
use common::structs::{SearchField, SearchKind};
use folium_lib::services::links::RepoIndex;
use folium_lib::services::search::SearchService;

use super::links_fixture::LinksFixture;
use crate::services::files::fixture::Fixture;

const NOTES: usize = 5000;

impl LinksFixture {
    // Notes of about 3 KB with 7 links each, in 50 folders.
    fn made_set() -> Self {
        let fixture = Self::new(&[]);
        let filler = "The quick grey fox walks over the old stone bridge at dawn. ".repeat(48);
        for number in 0..NOTES {
            let mut text = format!("# Note {number}\n\n{filler}\n");
            for step in 1..=7 {
                let other = (number * 7 + step * 131) % NOTES;
                writeln!(text, "See [[note {other}]] too.").unwrap();
            }
            let path = format!("folder {}/note {number}.md", number % 50);
            fixture.base.write(&path, text.as_bytes());
        }
        fixture
    }
}

#[tokio::test]
#[ignore = "measures a release build; run it by hand"]
async fn links_of_five_thousand_notes_are_fast() {
    // The limits are for a release build.
    if cfg!(debug_assertions) {
        println!("NOT RUN: speed is measured in a release build");
        return;
    }
    let fixture = LinksFixture::made_set();

    let started = Instant::now();
    let mut index = RepoIndex::build(&fixture.base.root).unwrap();
    let build = started.elapsed();

    let changed = "folder 1/note 1.md".to_string();
    fixture.base.write(&changed, b"[[note 2]] changed");
    let started = Instant::now();
    index.apply(std::slice::from_ref(&changed)).unwrap();
    let apply = started.elapsed();

    let search = SearchService::new_shared(
        fixture.base.repos.clone(),
        fixture.links.clone(),
        fixture.base.files.clone(),
    );
    fixture.outgoing(&changed).await;
    let mut searches = Vec::new();
    for query in ["note 4321", "stone bridge", "e", "nothing like this"] {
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
        let started = Instant::now();
        let response = search.search(request).await.unwrap();
        searches.push((query, started.elapsed(), response.hits.len()));
    }
    let started = Instant::now();
    let graph = index.graph();
    let graph_time = started.elapsed();

    let mut report = format!("release build, {NOTES} notes\n");
    writeln!(report, "build: {} ms", build.as_millis()).unwrap();
    writeln!(
        report,
        "one changed file: {:.2} ms",
        apply.as_secs_f64() * 1e3
    )
    .unwrap();
    for (query, time, hits) in &searches {
        writeln!(
            report,
            "search \"{query}\": {} ms, {hits} hits",
            time.as_millis()
        )
        .unwrap();
    }
    writeln!(
        report,
        "graph (for information): {} ms, {} lines",
        graph_time.as_millis(),
        graph.edges.len()
    )
    .unwrap();
    println!("{report}");
    if let Some(folder) = env::var_os("FOLIUM_PROOF_DIR") {
        fs::write(PathBuf::from(folder).join("speed.txt"), &report).unwrap();
    }

    assert!(build < Duration::from_secs(1), "{report}");
    assert!(apply < Duration::from_millis(20), "{report}");
    for (_, time, _) in &searches {
        assert!(*time < Duration::from_millis(100), "{report}");
    }
}
