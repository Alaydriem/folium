use common::request::AddRepo;
use common::structs::{AppSettings, GitIdentity, Repo, RepoSettings};
use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn list_repos(state: State<'_, AppState>) -> Result<Vec<Repo>, String> {
    state.repos.list().await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn add_repo(request: AddRepo, state: State<'_, AppState>) -> Result<Repo, String> {
    state.repos.add(request).await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn folder_syncs(root: String, state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state.repos.folder_syncs(&root).await)
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn cancel_clone(
    clone_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.repos.cancel_clone(&clone_id);
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn remove_repo(repo_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .repos
        .remove(&repo_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn update_repo(
    repo_id: String,
    name: String,
    settings: RepoSettings,
    state: State<'_, AppState>,
) -> Result<Repo, String> {
    state
        .repos
        .update(&repo_id, name, settings)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn set_repo_token(
    repo_id: String,
    token: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .repos
        .set_token(&repo_id, token)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn repo_address(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    state
        .repos
        .address(&repo_id)
        .await
        .map_err(|e| e.to_string())
}

// True when the address needs a token that is not there.
#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn set_repo_address(
    repo_id: String,
    address: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .sync
        .set_address(&repo_id, &address)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn get_app_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.repos.app_settings().await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn git_identity(state: State<'_, AppState>) -> Result<GitIdentity, String> {
    state.repos.git_identity().await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn set_app_settings(
    settings: AppSettings,
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
) -> Result<AppSettings, String> {
    state
        .set_app_settings(settings, &window)
        .await
        .map_err(|e| e.to_string())
}
