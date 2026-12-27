use tauri::{Manager, RunEvent};
use tauri_plugin_curia::curia;

use crate::app_setup::AppSetup;
use crate::app_state::AppState;
use crate::commands;
use crate::services::artifacts::ArtifactGuard;
#[cfg(desktop)]
use crate::services::artifacts::PreviewWindow;

// Builds the Tauri app and runs it until it exits.
#[derive(Default)]
pub struct FoliumApp;

impl FoliumApp {
    pub fn new() -> Self {
        Self
    }

    // On Windows the window is made in the setup, with arguments that follow a setting.
    fn context() -> tauri::Context<tauri::Wry> {
        #[allow(unused_mut)]
        let mut context = tauri::generate_context!();
        #[cfg(windows)]
        for window in &mut context.config_mut().app.windows {
            window.create = false;
        }
        context
    }

    pub fn run(self) {
        #[allow(unused_mut)]
        let mut builder = tauri::Builder::default();

        // Registered first, so a second launch hands off before anything else starts.
        #[cfg(desktop)]
        {
            builder = builder
                .plugin(tauri_plugin_single_instance::init(
                    |app, _args, _cwd| match app.get_webview_window("main") {
                        Some(window) => {
                            let _ = window.set_focus();
                        }
                        None => curia::warn!("second instance launched with no main window"),
                    },
                ))
                .plugin(tauri_plugin_process::init())
                .on_window_event(|window, event| {
                    if matches!(event, tauri::WindowEvent::Destroyed) && window.label() == "main" {
                        PreviewWindow::destroy_all(window.app_handle());
                    }
                    if let tauri::WindowEvent::Focused(focused) = event
                        && let Some(state) = window.try_state::<AppState>()
                    {
                        if *focused {
                            state.resumed();
                        } else {
                            state.backgrounded();
                        }
                    }
                });
        }

        #[cfg(target_os = "android")]
        {
            builder = builder.plugin(tauri_plugin_phone_sync::PhoneSync::init());
        }

        let commands: fn(tauri::ipc::Invoke) -> bool = tauri::generate_handler![
            commands::repo::list_repos,
            commands::repo::add_repo,
            commands::repo::folder_syncs,
            commands::repo::cancel_clone,
            commands::repo::remove_repo,
            commands::repo::update_repo,
            commands::repo::set_repo_token,
            commands::repo::repo_address,
            commands::repo::set_repo_address,
            commands::repo::get_app_settings,
            commands::repo::set_app_settings,
            commands::repo::git_identity,
            commands::file::list_tree,
            commands::file::open_document,
            commands::file::save_document,
            commands::file::merge_document,
            commands::file::create_note,
            commands::file::create_folder,
            commands::file::create_idea,
            commands::file::add_attachment,
            commands::file::add_file,
            commands::file::add_folder,
            commands::file::rename_preview,
            commands::file::rename_entry,
            commands::file::duplicate_entry,
            commands::file::delete_entry,
            commands::file::reveal_entry,
            commands::file::open_external,
            commands::trash::list_trash,
            commands::trash::restore_trash,
            commands::link::note_links,
            commands::link::link_choices,
            commands::link::resolve_link,
            commands::link::append_link,
            commands::link::link_to,
            commands::graph::get_graph,
            commands::graph::get_graph_layout,
            commands::graph::set_graph_layout,
            commands::look::look_get,
            commands::look::look_set_folder,
            commands::look::look_set_pin,
            commands::look::look_set_cover,
            commands::search::search,
            commands::sync::sync_now,
            commands::sync::get_sync_state,
            commands::sync::get_sync_trouble,
            commands::sync::take_open_sync,
            commands::sync::ask_notices,
            commands::sync::answer_deletions,
            commands::sync::answer_conflict,
            commands::sync::list_hidden,
            commands::sync::keep_hidden,
            commands::sync::sync_history,
            commands::sync::note_dates,
            commands::sync::restore_version,
            commands::artifact::list_artifacts,
            commands::artifact::artifact_access,
            commands::artifact::artifact_preview,
            commands::artifact::restart_needed,
            commands::artifact::artifact_storage_get,
            commands::artifact::artifact_storage_set,
            commands::artifact::artifact_storage_all,
            commands::artifact::artifact_storage_clear,
            commands::artifact::file_url,
            commands::remote_image::load_remote_image,
        ];

        let result = builder
            .plugin(tauri_plugin_dialog::init())
            .plugin(tauri_plugin_curia::init())
            .plugin(tauri_plugin_keyring::init())
            // The plugin's click script would run inside artifact frames too.
            .plugin(
                tauri_plugin_opener::Builder::new()
                    .open_js_links_on_click(false)
                    .build(),
            )
            .plugin(tauri_plugin_os::init())
            .plugin(
                tauri_plugin_store::Builder::default()
                    .default_serialize_fn(|cache| {
                        let sorted: std::collections::BTreeMap<_, _> = cache.iter().collect();
                        serde_json::to_vec_pretty(&sorted).map_err(Into::into)
                    })
                    .build(),
            )
            .plugin(
                tauri::plugin::Builder::<tauri::Wry>::new("frame-guard")
                    .js_init_script_on_all_frames(ArtifactGuard::FRAME_SCRIPT)
                    .build(),
            )
            .register_asynchronous_uri_scheme_protocol(
                ArtifactGuard::SCHEME,
                |context, request, responder| {
                    let handle = context.app_handle().clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        responder.respond(handle.state::<AppState>().artifacts.serve(&request));
                    });
                },
            )
            .invoke_handler(move |invoke| {
                // An artifact has no way to a command. This holds should such a way open.
                if ArtifactGuard::from_artifact(invoke.message.headers()) {
                    invoke.resolver.reject("an artifact cannot call a command");
                    return true;
                }
                commands(invoke)
            })
            .setup(|app| {
                AppSetup::new(app.handle().clone())
                    .run(app)
                    .map_err(Into::into)
            })
            .build(Self::context());

        match result {
            Ok(app) => app.run(|handle, event| match event {
                // A phone can end an app in the background with no other event.
                #[cfg(target_os = "android")]
                RunEvent::WindowEvent {
                    event: tauri::WindowEvent::Suspended,
                    ..
                } => {
                    if let Some(state) = handle.try_state::<AppState>() {
                        state.left();
                    }
                }
                // A panel of iOS over the app does this too, so it only saves.
                #[cfg(target_os = "ios")]
                RunEvent::WindowEvent {
                    event: tauri::WindowEvent::Suspended,
                    ..
                } => {
                    if let Some(state) = handle.try_state::<AppState>() {
                        state.backgrounded();
                    }
                }
                #[cfg(mobile)]
                RunEvent::WindowEvent {
                    event: tauri::WindowEvent::Resumed,
                    ..
                } => {
                    if let Some(state) = handle.try_state::<AppState>() {
                        state.resumed();
                    }
                }
                RunEvent::Exit => {
                    if let Some(state) = handle.try_state::<AppState>() {
                        tauri::async_runtime::block_on(state.stop());
                    }
                }
                _ => {}
            }),
            Err(e) => curia::error!("the app could not start", { "error": e.to_string() }),
        }
    }
}
