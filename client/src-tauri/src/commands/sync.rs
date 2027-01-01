use common::request::ConnectSync;
use common::structs::{
    BroughtBack, ConflictAnswer, DeletionAnswer, HiddenGroup, HistoryChange, HistoryEntry,
    NoteDates, NoteVersions, RepoPath, SetupOutcome, SyncState, SyncTrouble, VersionPlace,
    VersionText,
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
pub(crate) async fn connect_sync(
    request: ConnectSync,
    state: State<'_, AppState>,
) -> Result<SetupOutcome, String> {
    state.sync.connect(request).await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn cancel_connect(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.sync.cancel_connect(&repo_id);
    Ok(())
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
pub(crate) async fn history_change(
    repo_id: String,
    entry_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<HistoryChange, String> {
    state
        .sync
        .history_change(&repo_id, &entry_id, path)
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
pub(crate) async fn note_versions(
    repo_id: String,
    path: RepoPath,
    limit: usize,
    state: State<'_, AppState>,
) -> Result<NoteVersions, String> {
    state
        .sync
        .note_versions(&repo_id, path, limit)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn note_version(
    repo_id: String,
    path: RepoPath,
    id: Option<String>,
    since: Option<VersionPlace>,
    state: State<'_, AppState>,
) -> Result<VersionText, String> {
    state
        .sync
        .note_version(&repo_id, path, id, since)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn bring_back_version(
    repo_id: String,
    path: RepoPath,
    id: String,
    version_path: RepoPath,
    state: State<'_, AppState>,
) -> Result<BroughtBack, String> {
    state
        .sync
        .bring_back_version(&repo_id, path, id, version_path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn undo_bring_back(
    repo_id: String,
    path: RepoPath,
    id: String,
    version_path: RepoPath,
    trash_id: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .sync
        .undo_bring_back(&repo_id, path, id, version_path, trash_id)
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

// The person left a note that they changed, so its version is made at once.
#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn note_left(repo_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state.sync.note_left(Some(&repo_id));
    Ok(())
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
