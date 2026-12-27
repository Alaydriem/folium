use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn load_remote_image(
    url: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .remote_images
        .load(&url)
        .await
        .map_err(|e| e.to_string())
}
