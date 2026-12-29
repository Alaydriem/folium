use common::structs::{FolderLookChange, LookData, RepoPath};
use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn look_get(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<LookData, String> {
    state.look.get(&repo_id).await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn look_set_folder(
    repo_id: String,
    change: FolderLookChange,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .look
        .set_folder(&repo_id, change)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn look_set_pin(
    repo_id: String,
    path: RepoPath,
    pinned: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .look
        .set_pin(&repo_id, path, pinned)
        .await
        .map_err(|e| e.to_string())
}

// A cover of None takes the cover away.
#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn look_set_cover(
    repo_id: String,
    path: RepoPath,
    cover: Option<RepoPath>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .look
        .set_cover(&repo_id, path, cover)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn look_mark_set(
    repo_id: String,
    path: RepoPath,
    marked: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .look
        .mark_set(&repo_id, path, marked)
        .await
        .map_err(|e| e.to_string())
}

// A cover of None takes the cover of the set away.
#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn look_choose_set_cover(
    repo_id: String,
    path: RepoPath,
    cover: Option<RepoPath>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .look
        .choose_set_cover(&repo_id, path, cover)
        .await
        .map_err(|e| e.to_string())
}
