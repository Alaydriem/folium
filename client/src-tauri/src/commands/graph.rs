use common::structs::{GraphData, GraphLayout, GraphLayoutChange};
use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn get_graph(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<GraphData, String> {
    state.graph.data(&repo_id).await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn get_graph_layout(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<GraphLayout, String> {
    state
        .graph
        .layout(&repo_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn set_graph_layout(
    repo_id: String,
    change: GraphLayoutChange,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .graph
        .change_layout(&repo_id, change)
        .await
        .map_err(|e| e.to_string())
}
