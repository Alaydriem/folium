use tauri::{AppHandle, State};

use crate::app_state::AppState;
use crate::tray::Background;

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn window_stays(
    app: AppHandle,
    background: State<'_, Background>,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let settings = state
        .repos
        .app_settings()
        .await
        .map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let icon = Background::icon_answers(&app);
    #[cfg(not(windows))]
    let icon = {
        let _ = app;
        true
    };
    Ok(background.stays(settings.keep_running) && icon)
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn hide_window(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    Background::hide(&app).map_err(|e| e.to_string())?;
    #[cfg(mobile)]
    let _ = app;
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn show_window(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    Background::show(&app);
    #[cfg(mobile)]
    let _ = app;
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn quit_app(app: AppHandle) -> Result<(), String> {
    app.exit(0);
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn listens_for_quit(background: State<'_, Background>) -> Result<(), String> {
    background.page_listens();
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn quit_taken(
    number: u64,
    background: State<'_, Background>,
) -> Result<(), String> {
    background.quit.taken(number);
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn saved_for_end(
    round: u64,
    background: State<'_, Background>,
) -> Result<(), String> {
    background.session.saved(round);
    Ok(())
}

// A start by a person shows the window, also when a sign-in started Folium the first time.
#[tauri::command(rename_all = "snake_case")]
pub(crate) async fn restart_app(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    Background::restart(&app).await;
    #[cfg(mobile)]
    let _ = app;
    Ok(())
}
