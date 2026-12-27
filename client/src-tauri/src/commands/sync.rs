use common::structs::{
    ConflictAnswer, DeletionAnswer, HiddenGroup, HistoryEntry, NoteDates, RepoPath, SyncState,
    SyncTrouble,
};
use common::traits::SyncHost;
use tauri::State;

use crate::app_state::AppState;
use crate::host::OpenRequest;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn sync_now(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<SyncState, String> {
    state
        .sync
        .sync_now(&repo_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn get_sync_state(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<SyncState, String> {
    state.sync.state(&repo_id).await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn get_sync_trouble(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<Option<SyncTrouble>, String> {
    state
        .sync
        .trouble(&repo_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn answer_deletions(
    repo_id: String,
    answer: DeletionAnswer,
    state: State<'_, AppState>,
) -> Result<SyncState, String> {
    state
        .sync
        .answer_deletions(&repo_id, answer)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn answer_conflict(
    repo_id: String,
    path: RepoPath,
    answer: ConflictAnswer,
    state: State<'_, AppState>,
) -> Result<SyncState, String> {
    state
        .sync
        .answer_conflict(&repo_id, path, answer)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn list_hidden(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<HiddenGroup>, String> {
    state.sync.hidden(&repo_id).await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn keep_hidden(
    repo_id: String,
    folder: Option<RepoPath>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .sync
        .keep_hidden(&repo_id, folder)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn sync_history(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<HistoryEntry>, String> {
    state
        .sync
        .history(&repo_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn note_dates(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<NoteDates, String> {
    state
        .sync
        .note_dates(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn restore_version(
    repo_id: String,
    entry_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .sync
        .restore_version(&repo_id, &entry_id, path)
        .await
        .map_err(|e| e.to_string())
}

// The repo of the notice that the person tapped, one time for each tap.
#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn take_open_sync(state: State<'_, AppState>) -> Result<Option<String>, String> {
    OpenRequest::take(&state.repos)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn ask_notices(state: State<'_, AppState>) -> Result<(), String> {
    state.host.ask();
    Ok(())
}
