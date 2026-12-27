use super::fixture::Fixture;
use super::text_model::Model;
use super::text_random::Random;

// The 2000 cases run in parts side by side, because each save waits for the disk. A part has a
// repo and a seed of its own.
struct Part;

impl Part {
    const COUNT: u64 = 10;
    const CASES: u64 = 200;

    async fn run(part: u64) {
        let fixture = Fixture::new();
        let mut random = Random::new(0x5eed_f01d_2026_1225 + part * 0x9e37_79b9);
        for case in part * Self::CASES..(part + 1) * Self::CASES {
            let bom = if random.below(4) == 0 { "\u{feff}" } else { "" };
            let body = random.text(40);
            let original = format!("{bom}{body}");
            fixture.write("Note.md", original.as_bytes());
            let text = fixture.text("Note.md").await;
            assert_eq!(text, Model::normal(&body), "case {case}: {original:?}");
            let edits = random.edits(&text);

            fixture.save("Note.md", edits.clone()).await.unwrap();

            let saved = String::from_utf8(fixture.read("Note.md")).unwrap();
            let context = format!("case {case}: {original:?} {edits:?} -> {saved:?}");
            assert_eq!(
                fixture.text("Note.md").await,
                Model::apply(&text, &edits),
                "{context}"
            );
            assert!(saved.starts_with(bom), "{context}");
            let Some((first, last)) = edits.first().zip(edits.last()) else {
                assert_eq!(saved, original, "{context}");
                continue;
            };
            // Everything before the first edit and after the last one keeps its bytes.
            let head = bom.len() + Model::bytes_before(&body, first.from);
            let tail = bom.len() + Model::bytes_before(&body, last.to);
            assert!(
                saved.as_bytes().starts_with(&original.as_bytes()[..head]),
                "{context}"
            );
            assert!(
                saved.as_bytes().ends_with(&original.as_bytes()[tail..]),
                "{context}"
            );
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn random_edits_match_a_simple_model() {
    let mut parts = tokio::task::JoinSet::new();
    for part in 0..Part::COUNT {
        parts.spawn(Part::run(part));
    }
    while let Some(done) = parts.join_next().await {
        done.unwrap();
    }
}
