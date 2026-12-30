use common::request::{AddFileRequest, MergeRequest, SaveRequest};
use common::response::{MergeOutcome, OpenWithOutcome, SaveOutcome};
use common::structs::{Attachment, Document, RenamePreview, RepoPath, TrashItem, TreeEntry};
use tauri::State;

use crate::app_state::AppState;
use crate::services::files::TextHead;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn list_tree(
    repo_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<TreeEntry>, String> {
    state.files.tree(&repo_id).await.map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn count_notes(
    repo_id: String,
    folder: Option<RepoPath>,
    state: State<'_, AppState>,
) -> Result<u32, String> {
    state
        .files
        .count_notes(&repo_id, folder)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn open_document(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<Document, String> {
    state
        .files
        .open(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn text_head(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let file = state
        .files
        .absolute(&repo_id, path)
        .await
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || TextHead::of(&file))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn save_document(
    repo_id: String,
    request: SaveRequest,
    state: State<'_, AppState>,
) -> Result<SaveOutcome, String> {
    state
        .files
        .save(&repo_id, request)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn merge_document(
    repo_id: String,
    request: MergeRequest,
    state: State<'_, AppState>,
) -> Result<MergeOutcome, String> {
    state
        .files
        .merge(&repo_id, request)
        .await
        .map_err(|e| e.to_string())
}

// `name` can be given with or without `.md`.
#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn create_note(
    repo_id: String,
    folder: Option<RepoPath>,
    name: String,
    state: State<'_, AppState>,
) -> Result<Document, String> {
    state
        .files
        .create(&repo_id, folder, name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn create_folder(
    repo_id: String,
    folder: Option<RepoPath>,
    name: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .files
        .create_folder(&repo_id, folder, name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn add_folder(
    repo_id: String,
    folder: Option<RepoPath>,
    name: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .files
        .add_folder(&repo_id, folder, name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn create_idea(
    repo_id: String,
    text: String,
    state: State<'_, AppState>,
) -> Result<Document, String> {
    state
        .files
        .create_idea(&repo_id, text)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn add_attachment(
    repo_id: String,
    note_path: RepoPath,
    name: String,
    data_base64: String,
    state: State<'_, AppState>,
) -> Result<Attachment, String> {
    state
        .links
        .add_attachment(&repo_id, note_path, name, data_base64)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn add_file(
    repo_id: String,
    request: AddFileRequest,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .files
        .add_file(&repo_id, request)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn rename_preview(
    repo_id: String,
    from: RepoPath,
    to: RepoPath,
    state: State<'_, AppState>,
) -> Result<RenamePreview, String> {
    state
        .links
        .rename_preview(&repo_id, from, to)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn rename_entry(
    repo_id: String,
    from: RepoPath,
    to: RepoPath,
    accepted_unread: Vec<RepoPath>,
    state: State<'_, AppState>,
) -> Result<RenamePreview, String> {
    state
        .links
        .rename(&repo_id, from, to, accepted_unread)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn duplicate_entry(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .files
        .duplicate(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn delete_entry(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<TrashItem, String> {
    state
        .links
        .delete(&repo_id, path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn reveal_entry(
    repo_id: String,
    path: Option<RepoPath>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let file = state
        .local_path(&repo_id, path)
        .await
        .map_err(|e| e.to_string())?;
    state.opener.reveal(&file).map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn open_external(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let file = state
        .files
        .external_path(&repo_id, path)
        .await
        .map_err(|e| e.to_string())?;
    state.opener.open(&file).map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn open_with(
    repo_id: String,
    path: RepoPath,
    state: State<'_, AppState>,
) -> Result<OpenWithOutcome, String> {
    let chosen = state
        .files
        .chosen_path(&repo_id, path)
        .await
        .map_err(|e| e.to_string())?;
    let Some(file) = chosen else {
        return Ok(OpenWithOutcome::ProgramRefused);
    };
    let opener = state.opener.clone();
    // It waits for the person, so it has a blocking thread.
    tauri::async_runtime::spawn_blocking(move || opener.open_with(&file))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    Ok(OpenWithOutcome::Opened)
}
