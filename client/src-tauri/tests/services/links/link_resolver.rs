use super::links_fixture::LinksFixture;
use crate::services::files::fixture::Fixture;

#[tokio::test]
async fn exact_path() {
    let fixture = LinksFixture::new(&[("a/B.md", ""), ("B.md", ""), ("x/a/B.md", "")]);

    assert_eq!(
        fixture.resolved("[[a/B]]", "x/N.md").await.as_deref(),
        Some("a/B.md")
    );
    assert_eq!(
        fixture.resolved("[[a/B.md]]", "x/N.md").await.as_deref(),
        Some("a/B.md")
    );
}

#[tokio::test]
async fn longest_end_of_path() {
    let fixture = LinksFixture::new(&[
        ("Characters/Walnut.md", ""),
        ("Old/Walnut.md", ""),
        ("x/y/Places/Hall.md", ""),
        ("Places/Other/Hall.md", ""),
    ]);

    let long = "[[Books/North Side/Characters/Walnut]]";
    assert_eq!(
        fixture.resolved(long, "Old/N.md").await.as_deref(),
        Some("Characters/Walnut.md")
    );
    assert_eq!(
        fixture
            .resolved("[[y/Places/Hall]]", "N.md")
            .await
            .as_deref(),
        Some("x/y/Places/Hall.md")
    );
}

#[tokio::test]
async fn name_in_same_folder_first() {
    let fixture = LinksFixture::new(&[
        ("B.md", ""),
        ("deep/er/B.md", ""),
        ("deep/er/N.md", ""),
        ("a/C.md", ""),
        ("z/y/C.md", ""),
    ]);

    // The exact path comes before the same folder.
    assert_eq!(
        fixture.resolved("[[B]]", "deep/er/N.md").await.as_deref(),
        Some("B.md")
    );
    assert_eq!(
        fixture.resolved("[[C]]", "z/y/N.md").await.as_deref(),
        Some("z/y/C.md")
    );
    assert_eq!(
        fixture.resolved("[[C]]", "N.md").await.as_deref(),
        Some("a/C.md")
    );
}

#[tokio::test]
async fn exact_case_before_other_case() {
    let fixture = LinksFixture::new(&[("a/Magic.md", ""), ("b/c/magic.md", "")]);

    assert_eq!(
        fixture.resolved("[[magic]]", "N.md").await.as_deref(),
        Some("b/c/magic.md")
    );
    assert_eq!(
        fixture.resolved("[[Magic]]", "N.md").await.as_deref(),
        Some("a/Magic.md")
    );
    assert_eq!(
        fixture.resolved("[[MAGIC]]", "N.md").await.as_deref(),
        Some("a/Magic.md")
    );
}

#[tokio::test]
async fn equal_matches_return_choices() {
    let fixture = LinksFixture::new(&[("b/Twin.md", ""), ("a/Twin.md", ""), ("N.md", "[[Twin]]")]);

    let link = fixture.outgoing("N.md").await.remove(0);
    let resolved = fixture
        .links
        .resolve(Fixture::REPO, "[[Twin]]".into(), Fixture::path("N.md"))
        .await
        .unwrap();

    assert_eq!(link.to_path.as_deref(), Some("a/Twin.md"));
    assert_eq!(link.choices, ["a/Twin.md", "b/Twin.md"]);
    assert_eq!(resolved.choices, link.choices);
}

#[tokio::test]
async fn image_and_html_targets() {
    let fixture = LinksFixture::new(&[
        ("top/.attachments/map.png", ""),
        ("top/Page one.html", ""),
        (
            "top/N.md",
            "[[map.png]] [[Page one.html]] ![m](.attachments/map.png)",
        ),
    ]);

    assert_eq!(
        fixture.targets("top/N.md").await,
        [
            Some("top/.attachments/map.png".to_string()),
            Some("top/Page one.html".to_string()),
            Some("top/.attachments/map.png".to_string()),
        ]
    );
}

#[tokio::test]
async fn no_match_returns_none() {
    let fixture = LinksFixture::new(&[
        (".folium/Hidden.md", ""),
        ("N.md", "[[Hidden]] [[Nobody#Part]] [x](../out.md)"),
    ]);

    let resolved = fixture
        .links
        .resolve(
            Fixture::REPO,
            "[[Nobody#Part]]".into(),
            Fixture::path("N.md"),
        )
        .await
        .unwrap();

    assert_eq!(resolved.path, None);
    assert_eq!(resolved.heading.as_deref(), Some("Part"));
    assert_eq!(fixture.targets("N.md").await, [None, None, None]);
}

#[tokio::test]
async fn the_fewest_folders_win_among_equal_names() {
    let fixture = LinksFixture::new(&[("N.md", "[[T]]"), ("a/b/T.md", ""), ("c/T.md", "")]);

    assert_eq!(fixture.targets("N.md").await, [Some("c/T.md".to_string())]);
}

#[tokio::test]
async fn composed_and_decomposed_accents_are_the_same_name() {
    let fixture = LinksFixture::new(&[("N.md", "[[S\u{e1}rien]]"), ("x/Sa\u{301}rien.md", "")]);

    assert_eq!(
        fixture.targets("N.md").await,
        [Some("x/Sa\u{301}rien.md".to_string())]
    );
}

#[tokio::test]
async fn a_markdown_address_is_read_from_the_folder_of_the_note_first() {
    let fixture = LinksFixture::new(&[("a/N.md", "[t](T.md)"), ("T.md", ""), ("a/T.md", "")]);

    assert_eq!(
        fixture.targets("a/N.md").await,
        [Some("a/T.md".to_string())]
    );
}
