use std::sync::Arc;

use common::structs::{GraphData, GraphLayout, GraphLayoutChange, PlacedNode};
use folium_lib::services::graph::GraphService;

use crate::services::files::fixture::Fixture;
use crate::services::links::links_fixture::LinksFixture;

impl LinksFixture {
    fn graph(&self) -> Arc<GraphService> {
        GraphService::new_shared(
            self.base.repos.clone(),
            self.links.clone(),
            self.base.events.clone(),
        )
    }

    async fn graph_data(&self) -> GraphData {
        self.graph().data(Fixture::REPO).await.unwrap()
    }
}

#[tokio::test]
async fn two_way_link_is_one_line() {
    let fixture = LinksFixture::new(&[
        ("x/A.md", "[[B]] and again [[B]] and [[A]]"),
        ("y/B.md", "[[A]]"),
        ("Alone.md", ""),
    ]);

    let graph = fixture.graph_data().await;

    assert_eq!(graph.edges.len(), 1);
    assert_eq!(graph.edges[0].a, "x/A.md");
    assert_eq!(graph.edges[0].b, "y/B.md");
    assert_eq!(graph.edges[0].links.len(), 3);
    let nodes: Vec<(&str, &str, &str, u32)> = graph
        .nodes
        .iter()
        .map(|node| {
            (
                node.path.as_str(),
                node.title.as_str(),
                node.folder.as_str(),
                node.links,
            )
        })
        .collect();
    assert_eq!(
        nodes,
        [
            ("Alone.md", "Alone", "", 0),
            ("x/A.md", "A", "x", 1),
            ("y/B.md", "B", "y", 1),
        ]
    );
}

#[tokio::test]
async fn tags_and_mentions_make_no_line() {
    let fixture = LinksFixture::new(&[
        ("f/A.md", "#B @B B f/B.md #tag"),
        ("f/B.md", "#tag A, mentions A"),
        ("f/tag.md", "`[[A]]` <!-- [[B]] -->"),
    ]);

    assert_eq!(fixture.graph_data().await.edges, []);
}

#[tokio::test]
async fn links_to_images_make_no_node() {
    let fixture = LinksFixture::new(&[
        ("A.md", "[[p.png]] [[v.html]] [[Missing]]"),
        (".attachments/p.png", ""),
        ("v.html", ""),
    ]);

    let graph = fixture.graph_data().await;

    assert_eq!(graph.nodes.len(), 1);
    assert_eq!(graph.edges, []);
}

#[tokio::test]
async fn a_layout_is_saved_one_item_on_each_line_sorted() {
    let fixture = LinksFixture::new(&[]);
    let graph = fixture.graph();
    assert_eq!(
        graph.layout(Fixture::REPO).await.unwrap(),
        GraphLayout::default()
    );
    let layout = GraphLayoutChange {
        placed: vec![
            PlacedNode {
                path: "b.md".into(),
                x: 1.5,
                y: -2.0,
            },
            PlacedNode {
                path: "a \"q\".md".into(),
                x: 0.0,
                y: 3.25,
            },
        ],
        left_out: vec!["Z".into(), "Drafts".into()],
        ..GraphLayoutChange::default()
    };

    graph.change_layout(Fixture::REPO, layout).await.unwrap();

    assert_eq!(
        fixture.text(".folium/graph.json"),
        "{\"left_out\":[\n\"Drafts\",\n\"Z\"\n],\"placed\":[\n{\"path\":\"a \\\"q\\\".md\",\"x\":0.0,\"y\":3.25},\n{\"path\":\"b.md\",\"x\":1.5,\"y\":-2.0}\n]}\n"
    );
    let read = graph.layout(Fixture::REPO).await.unwrap();
    assert_eq!(read.left_out, ["Drafts", "Z"]);
    assert_eq!(read.placed[1].x, 1.5);
}

#[tokio::test]
async fn damaged_layout_file_is_kept_and_reported() {
    let damaged = b"<<<<<<< HEAD\n{\"placed\":[";
    let fixture = LinksFixture::new(&[]);
    fixture.base.write(".folium/graph.json", damaged);
    let graph = fixture.graph();

    let layout = graph.layout(Fixture::REPO).await.unwrap();
    let again = graph.layout(Fixture::REPO).await.unwrap();

    let copy = layout.damaged_copy.clone().unwrap();
    let one_place = GraphLayoutChange {
        placed: vec![PlacedNode {
            path: "a.md".into(),
            x: 1.0,
            y: 1.0,
        }],
        ..GraphLayoutChange::default()
    };
    assert_eq!(again.damaged_copy.as_deref(), Some(copy.as_str()));
    assert_eq!(layout.placed, []);
    assert_eq!(fixture.base.read(&copy), damaged);

    graph.change_layout(Fixture::REPO, one_place).await.unwrap();
    assert_eq!(fixture.base.read(&copy), damaged);
    assert_eq!(
        graph.layout(Fixture::REPO).await.unwrap().damaged_copy,
        None
    );
}

#[tokio::test]
async fn a_layout_change_keeps_what_came_into_the_file_since() {
    let fixture = LinksFixture::new(&[("a.md", "")]);
    // As after a sync: a place that the page never saw, a key of a later version and a bad item.
    let synced = "{\"later\":1,\"left_out\":[\"Old\"],\"placed\":[{\"path\":\"far.md\",\"x\":1.0,\"y\":1.0},{\"path\":\"bad.md\"},{\"path\":\"gone.md\",\"x\":1.0,\"y\":1.0}]}";
    fixture.base.write(".folium/graph.json", synced.as_bytes());
    let change = GraphLayoutChange {
        placed: vec![PlacedNode {
            path: "a.md".into(),
            x: 2.0,
            y: 3.0,
        }],
        released: vec!["gone.md".into()],
        left_out: vec!["New".into()],
        shown: vec!["Old".into()],
    };

    fixture
        .graph()
        .change_layout(Fixture::REPO, change)
        .await
        .unwrap();

    assert_eq!(
        String::from_utf8(fixture.base.read(".folium/graph.json")).unwrap(),
        "{\"later\":1,\"left_out\":[\n\"New\"\n],\"placed\":[\n{\"path\":\"a.md\",\"x\":2.0,\"y\":3.0},\n{\"path\":\"far.md\",\"x\":1.0,\"y\":1.0}\n]}\n"
    );
    // The bad item is lost in the new file, so the old file is kept.
    assert!(
        fixture
            .base
            .names()
            .iter()
            .any(|name| name.contains("graph-damaged-"))
    );
}

#[tokio::test]
async fn a_damaged_layout_file_is_copied_before_it_is_replaced() {
    let fixture = LinksFixture::new(&[("a.md", "")]);
    fixture.base.write(".folium/graph.json", b"{damaged");

    fixture
        .graph()
        .change_layout(Fixture::REPO, GraphLayoutChange::default())
        .await
        .unwrap();

    let copies: Vec<String> = std::fs::read_dir(fixture.base.on_disk(".folium"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with("graph-damaged-"))
        .collect();
    assert_eq!(copies.len(), 1);
    assert_eq!(
        fixture.base.read(&format!(".folium/{}", copies[0])),
        b"{damaged"
    );
}
