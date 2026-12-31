use common::response::{OpenedFile, OutsideInfo};
use common::structs::RepoPath;
use tauri::State;

use crate::app_state::AppState;
use crate::services::outside::OutsideReader;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn take_open_files(state: State<'_, AppState>) -> Result<Vec<OpenedFile>, String> {
    Ok(state.take_open_files().await)
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn watch_outside(
    repo_id: String,
    path: RepoPath,
    on: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .outside
        .watch(&repo_id, path, on)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn outside_file(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<OutsideInfo, String> {
    OutsideReader::new(state.repos.clone())
        .read(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn choose_markdown_app(state: State<'_, AppState>) -> Result<(), String> {
    state
        .opener
        .choose_markdown_app()
        .map_err(|e| e.to_string())
}
