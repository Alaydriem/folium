use common::request::SearchRequest;
use common::response::SearchResponse;
use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn search(
    request: SearchRequest,
    state: State<'_, AppState>,
) -> Result<SearchResponse, String> {
    state
        .search
        .search(request)
        .await
        .map_err(|e| e.to_string())
}
