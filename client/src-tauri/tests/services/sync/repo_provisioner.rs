use std::fs;
use std::sync::Arc;

use common::request::AddRepo;

use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::events::EventBus;
use folium_lib::services::repos::RepoService;
use folium_lib::services::sync::RepoProvisioner;

use super::git::http::web_server::WebServer;
use super::git::sandbox::Sandbox;

#[tokio::test]
async fn a_failed_clone_leaves_no_folder_of_its_own() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let provisioner = RepoProvisioner::new(std::sync::Arc::new(TokenStore::memory()));
    let made = sandbox.path().join("made");
    let there = sandbox.path().join("there");
    fs::create_dir(&there).unwrap();
    let url = "http://127.0.0.1:1/r.git";

    assert!(provisioner.clone_to(url, &made, None).await.is_err());
    assert!(provisioner.clone_to(url, &there, None).await.is_err());
    assert!(!made.exists());
    assert!(there.is_dir());
    let left = fs::read_dir(sandbox.path())
        .unwrap()
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().starts_with(".folium-clone"))
        .count();
    assert_eq!(left, 0);

    provisioner
        .clone_to(&sandbox.remote_url(), &made, None)
        .await
        .unwrap();
    provisioner.open(&made, false).await.unwrap();
    assert_eq!(
        provisioner.current_branch(&made).await.unwrap().as_deref(),
        Some("main")
    );
    assert!(provisioner.open(&there, false).await.is_err());
    provisioner.init(&there).await.unwrap();
    provisioner.open(&there, false).await.unwrap();
}

// A made-up token with no prefix that names its maker, and the header that carries it.
const TOKEN: &str = "0123456789abcdef0123456789abcdef01234567";
const LOGIN: &str = "Basic Z2l0OjAxMjM0NTY3ODlhYmNkZWYwMTIzNDU2Nzg5YWJjZGVmMDEyMzQ1Njc=";

#[tokio::test]
async fn a_token_inside_the_address_is_kept_in_the_keyring_only() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let server = WebServer::git(sandbox.remote(), Some(LOGIN));
    let data = sandbox.path().join("data");
    let tokens = Arc::new(TokenStore::memory());
    let repos = RepoService::new(
        AppPaths::new(data.clone(), sandbox.path().join("cache")),
        tokens.clone(),
        RepoProvisioner::new_shared(tokens.clone()),
        EventBus::new(),
    );
    let host = server.url().replace("http://", "");
    let wrong = "f9".repeat(20);

    for (folder, user, field) in [
        ("bare", TOKEN.to_string(), None),
        ("pair", format!("git:{TOKEN}"), None),
        ("field", wrong, Some(TOKEN.to_string())),
    ] {
        let root = sandbox.path().join(folder);
        let added = repos
            .add(AddRepo::Clone {
                url: format!("http://{user}@{host}"),
                root: Some(root.to_string_lossy().into_owned()),
                token: field,
                clone_id: String::new(),
                sync: false,
                waiting: None,
            })
            .await
            .unwrap_or_else(|e| panic!("{folder}: {e}, logins {:?}", server.logins()));

        assert_eq!(tokens.get(&added.id).unwrap().as_deref(), Some(TOKEN));
        for file in [root.join(".git/config"), data.join("repos.json")] {
            assert!(
                !fs::read_to_string(file).unwrap().contains(TOKEN),
                "{folder}"
            );
        }
    }
}
