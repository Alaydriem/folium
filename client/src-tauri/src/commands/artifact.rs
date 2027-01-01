use std::collections::BTreeMap;

use common::response::ArtifactAccess;
use common::structs::{ArtifactItem, RepoPath, VersionPlace};
use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn list_artifacts(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<ArtifactItem>, String> {
    state
        .artifacts
        .list(&repo_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn artifact_preview(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    state
        .artifacts
        .preview(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn artifact_access(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<ArtifactAccess, String> {
    state
        .artifacts
        .access(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn past_page(
    repo_id: String,
    place: VersionPlace,
    state: State<'_, AppState>,
) -> Result<ArtifactAccess, String> {
    state
        .artifacts
        .past_access(&repo_id, place)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn past_picture(
    repo_id: String,
    place: VersionPlace,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    state
        .artifacts
        .past_picture(&repo_id, place)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn restart_needed(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state.artifacts.restart_needed())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn artifact_storage_get(
    repo_id: String,
    path: RepoPath,
    key: String,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    state
        .artifacts
        .storage_get(&repo_id, path, key)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn artifact_storage_set(
    repo_id: String,
    path: RepoPath,
    key: String,
    value: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .artifacts
        .storage_set(&repo_id, path, key, value)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn artifact_storage_all(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<BTreeMap<String, String>, String> {
    state
        .artifacts
        .storage_all(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn artifact_storage_clear(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .artifacts
        .storage_clear(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn file_url(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .artifacts
        .file_url(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}
