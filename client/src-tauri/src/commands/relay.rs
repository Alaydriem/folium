use common::structs::RelayStatus;
use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn join_relay(
    address: String,
    code: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .relay
        .join(&address, &code)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn leave_relay(state: State<'_, AppState>) -> Result<bool, String> {
    state.relay.leave().await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn relay_state(state: State<'_, AppState>) -> Result<RelayStatus, String> {
    Ok(state.relay.state())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn relay_device_code(state: State<'_, AppState>) -> Result<String, String> {
    state.relay.device_code().await.map_err(|e| e.to_string())
}
