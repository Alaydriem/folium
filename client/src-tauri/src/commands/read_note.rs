use common::structs::{NoteChange, OldTextBack, RepoPath, VersionText};
use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn note_opened(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<Option<NoteChange>, String> {
    state
        .read_notes
        .opened(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn note_read(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.read_notes.left(&repo_id, path).await;
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn note_change_text(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<VersionText, String> {
    state
        .sync
        .note_change_text(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn bring_back_read_text(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<OldTextBack, String> {
    state
        .sync
        .bring_back_read_text(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn undo_read_text(
    repo_id: String,
    path: RepoPath,
    version: String,
    trash_id: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .sync
        .undo_read_text(&repo_id, path, version, trash_id)
        .await
        .map_err(|e| e.to_string())
}
