use common::structs::TrashItem;
use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn list_trash(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<TrashItem>, String> {
    state.trash.list(&repo_id).await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn restore_trash(
    repo_id: String,
    id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .trash
        .restore(&repo_id, &id)
        .await
        .map_err(|e| e.to_string())
}
