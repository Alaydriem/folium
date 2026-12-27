use std::fs;
use std::sync::Arc;

use common::structs::{Repo, RepoSettings};
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::events::EventBus;
use folium_lib::services::repos::RepoService;
use folium_lib::services::sync::RepoProvisioner;

#[tokio::test]
async fn the_token_of_a_forgotten_repo_is_removed() {
    let dir = tempfile::tempdir().unwrap();
    let repos = vec![Repo {
        id: "test".to_string(),
        name: "Test".to_string(),
        root: dir.path().join("repo").to_string_lossy().into_owned(),
        missing: false,
        settings: RepoSettings::default(),
    }];
    fs::write(
        dir.path().join("repos.json"),
        serde_json::to_vec(&repos).unwrap(),
    )
    .unwrap();
    let tokens = Arc::new(TokenStore::memory());
    let service = RepoService::new(
        AppPaths::new(dir.path().to_path_buf(), dir.path().join("cache")),
        tokens.clone(),
        RepoProvisioner::new_shared(tokens.clone()),
        EventBus::new(),
    );
    let token = Some("made-up".to_string());
    service.set_token("test", token.clone()).await.unwrap();
    assert_eq!(tokens.get("test").unwrap(), token);

    service.remove("test").await.unwrap();

    assert_eq!(tokens.get("test").unwrap(), None);
}

// A token that an earlier version of the app stored must still be found.
#[test]
fn the_token_entry_keeps_its_name() {
    keyring_core::set_default_store(keyring_core::mock::Store::new().unwrap());
    let tokens = TokenStore::keyring("svc".to_string());
    assert_eq!(tokens.get("test").unwrap(), None);

    tokens.set("test", "made-up").unwrap();

    let entry = keyring_core::Entry::new("svc", "svc/test/password").unwrap();
    assert_eq!(entry.get_password().unwrap(), "made-up");
    assert_eq!(tokens.get("test").unwrap(), Some("made-up".to_string()));
    tokens.delete("test").unwrap();
    tokens.delete("test").unwrap();
    assert_eq!(tokens.get("test").unwrap(), None);
}

// No store is not the same as no token: the sync must try again later.
#[test]
fn a_keyring_that_is_not_there_is_an_error() {
    let tokens = TokenStore::keyring("svc".to_string());

    assert!(tokens.get("test").is_err());
}
