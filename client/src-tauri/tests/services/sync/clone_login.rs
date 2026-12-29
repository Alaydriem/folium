use folium_lib::services::sync::CloneLogin;

const SSH: &str = "The server did not accept an SSH key. Load a key that can see this repository into \
                   your SSH agent and try again.";
const NEEDS: &str = "This repository needs an access token.";
const REFUSED: &str = "The server refused the access token. Check the token and try again.";

#[test]
fn a_refused_clone_names_the_login_that_the_address_uses() {
    let long = "a1".repeat(20);
    for (url, token, wanted) in [
        ("git@host.example:me/notes.git", None, SSH),
        ("host.example:notes.git", None, SSH),
        ("ssh://git@host.example/notes.git", None, SSH),
        ("https://me@host.example/notes.git", None, NEEDS),
        ("https://host.example/notes.git", None, NEEDS),
        ("https://host.example/a@b.git", None, NEEDS),
        ("C:\\repos\\notes", None, NEEDS),
        ("https://me:secret@host.example/notes.git", None, REFUSED),
        (
            &format!("https://{long}@host.example/notes.git"),
            None,
            REFUSED,
        ),
        ("https://host.example/notes.git", Some("made-up"), REFUSED),
    ] {
        assert_eq!(CloneLogin::of(url, token).refusal(), wanted, "{url}");
    }
}
