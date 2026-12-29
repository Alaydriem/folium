use common::request::AddRepo;

#[test]
fn the_token_never_shows_in_debug_output() {
    let request = AddRepo::Clone {
        url: "https://user:secret-in-url@example.com/r.git".into(),
        root: Some("C:/repos/r".into()),
        token: Some("secret-token".into()),
        clone_id: "a".into(),
        sync: true,
        waiting: None,
    };

    let shown = format!("{request:?}");

    assert!(!shown.contains("secret"), "{shown}");
    assert!(shown.contains("C:/repos/r"));
}
