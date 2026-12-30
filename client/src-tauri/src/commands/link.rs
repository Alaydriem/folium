use common::response::LinkAnswer;
use common::structs::{Document, NoteLinks, RepoPath, ResolvedLink};
use tauri::State;

use crate::app_state::AppState;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn note_links(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<NoteLinks, String> {
    state
        .links
        .note_links(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn resolve_link(
    repo_id: String,
    raw: String,
    from_path: RepoPath,
    state: State<'_, AppState>,
) -> Result<ResolvedLink, String> {
    state
        .links
        .resolve(&repo_id, raw, from_path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn link_to(
    repo_id: String,
    from_path: RepoPath,
    to_path: RepoPath,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .links
        .link_to(&repo_id, from_path, to_path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn append_link(
    repo_id: String,
    path: RepoPath,
    target: RepoPath,
    state: State<'_, AppState>,
) -> Result<Document, String> {
    state
        .links
        .append(&repo_id, path, target)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn take_open_link(
    state: State<'_, AppState>,
) -> Result<Option<LinkAnswer>, String> {
    state.take_open_link().await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn find_link(
    link: String,
    state: State<'_, AppState>,
) -> Result<LinkAnswer, String> {
    state.find_link(&link).await.map_err(|e| e.to_string())
}
