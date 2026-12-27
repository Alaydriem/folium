use common::traits::SyncBackend;

use super::sandbox::Sandbox;

#[test]
fn hidden_notes_are_listed_with_the_rule_that_hides_them() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[(
        ".gitignore",
        b"# private\ndocs/\n*.draft.md\n!keep.draft.md\n",
    )]);
    std::fs::write(sandbox.path().join("home/ignore"), "secret.html\n").expect("global");
    let pc = sandbox.device("PC");
    pc.git(&[
        "config",
        "core.excludesFile",
        &format!(
            "{}/home/ignore",
            sandbox.path().to_string_lossy().replace('\\', "/")
        ),
    ]);
    pc.write("docs/plan.md", "12345");
    pc.write("docs/deep/er.md", "1");
    pc.write("docs/image.png", "png");
    pc.write("x.draft.md", "123");
    pc.write("keep.draft.md", "shown");
    pc.write("secret.html", "12");

    let groups = pc.backend.hidden().expect("hidden");

    let found: Vec<(String, u32, u64, String, u32)> = groups
        .iter()
        .map(|g| {
            (
                g.folder.clone(),
                g.files,
                g.size,
                g.rule.pattern.clone(),
                g.rule.line,
            )
        })
        .collect();
    assert_eq!(
        found,
        [
            (String::new(), 1, 3, "*.draft.md".to_string(), 3),
            (String::new(), 1, 2, "secret.html".to_string(), 1),
            ("docs".to_string(), 1, 5, "docs/".to_string(), 2),
            ("docs/deep".to_string(), 1, 1, "docs/".to_string(), 2),
        ]
    );
    assert_eq!(groups[2].rule.file, ".gitignore");
}
