#[cfg(desktop)]
use std::sync::Arc;

use tauri::{Manager, RunEvent};
use tauri_plugin_curia::curia;

use crate::app_setup::AppSetup;
use crate::app_state::AppState;
use crate::commands;
#[cfg(target_os = "macos")]
use crate::host::FileDoor;
use crate::services::artifacts::ArtifactGuard;
#[cfg(target_os = "ios")]
use crate::services::artifacts::PreviewApple;
#[cfg(target_os = "android")]
use crate::services::artifacts::PreviewPhone;
#[cfg(desktop)]
use crate::services::artifacts::PreviewWindow;
use crate::tray::Background;
#[cfg(desktop)]
use crate::tray::SignIn;
#[cfg(desktop)]
use crate::window::PlaceKeeper;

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
        // Before anything reads the identifier: folders, single start and keyring follow it.
        #[cfg(feature = "test-instance")]
        if let Some(name) = std::env::var_os(crate::test_instance::TestInstance::VARIABLE) {
            let identifier = &mut context.config_mut().identifier;
            *identifier = crate::test_instance::TestInstance::identifier(identifier, &name)
                .expect("the name of the test instance is not usable");
        }
        // The window is made hidden. The setup puts it in its place, and then shows it unless a
        // sign-in leaves it away.
        #[cfg(desktop)]
        for window in &mut context.config_mut().app.windows {
            window.visible = false;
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
                .plugin(tauri_plugin_single_instance::init(|app, args, folder| {
                    Background::started_again(app, &args, &folder)
                }))
                .plugin(
                    tauri_plugin_autostart::Builder::new()
                        .args([SignIn::ARGUMENT])
                        .build(),
                )
                .plugin(tauri_plugin_process::init())
                .on_window_event(|window, event| {
                    if matches!(event, tauri::WindowEvent::Destroyed) && window.label() == "main" {
                        PreviewWindow::destroy_all(window.app_handle());
                    }
                    if let tauri::WindowEvent::Focused(focused) = event
                        && let Some(state) = window.try_state::<AppState>()
                    {
                        #[cfg(feature = "test-instance")]
                        if *focused && crate::test_instance::TestInstance::hears_no_focus() {
                            return;
                        }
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
            builder = builder
                .plugin(tauri_plugin_page_picture::PagePicture::init())
                .plugin(tauri_plugin_phone_sync::PhoneSync::init());
        }

        let commands: fn(tauri::ipc::Invoke) -> bool = tauri::generate_handler![
            commands::repo::list_repos,
            commands::repo::add_repo,
            commands::repo::list_waiting_repos,
            commands::repo::remove_waiting_repo,
            commands::repo::look_at_folder,
            commands::repo::notebook_place,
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
            commands::file::count_notes,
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
            commands::file::open_with,
            commands::file::text_head,
            commands::trash::list_trash,
            commands::trash::restore_trash,
            commands::link::note_links,
            commands::link::resolve_link,
            commands::link::append_link,
            commands::link::link_to,
            commands::link::take_open_link,
            commands::link::find_link,
            commands::outside::take_open_files,
            commands::outside::watch_outside,
            commands::outside::outside_file,
            commands::outside::choose_markdown_app,
            commands::graph::get_graph,
            commands::graph::get_graph_layout,
            commands::graph::set_graph_layout,
            commands::look::look_get,
            commands::look::look_set_folder,
            commands::look::look_set_pin,
            commands::look::look_set_cover,
            commands::look::look_mark_set,
            commands::look::look_choose_set_cover,
            commands::search::search,
            commands::relay::join_relay,
            commands::relay::leave_relay,
            commands::relay::relay_state,
            commands::relay::relay_device_code,
            commands::sync::sync_now,
            commands::sync::connect_sync,
            commands::sync::cancel_connect,
            commands::sync::get_sync_state,
            commands::sync::get_sync_trouble,
            commands::sync::take_open_sync,
            commands::sync::ask_notices,
            commands::sync::answer_deletions,
            commands::sync::answer_conflict,
            commands::sync::list_hidden,
            commands::sync::keep_hidden,
            commands::sync::sync_history,
            commands::sync::history_change,
            commands::sync::note_dates,
            commands::sync::note_versions,
            commands::sync::note_version,
            commands::sync::bring_back_version,
            commands::sync::undo_bring_back,
            commands::sync::restore_version,
            commands::sync::note_left,
            commands::read_note::note_opened,
            commands::read_note::note_read,
            commands::read_note::note_change_text,
            commands::read_note::bring_back_read_text,
            commands::read_note::undo_read_text,
            commands::artifact::list_artifacts,
            commands::artifact::artifact_access,
            commands::artifact::artifact_preview,
            commands::artifact::past_page,
            commands::artifact::past_picture,
            commands::artifact::restart_needed,
            commands::artifact::artifact_storage_get,
            commands::artifact::artifact_storage_set,
            commands::artifact::artifact_storage_all,
            commands::artifact::artifact_storage_clear,
            commands::artifact::file_url,
            commands::remote_image::load_remote_image,
            commands::background::window_stays,
            commands::background::hide_window,
            commands::background::show_window,
            commands::background::quit_app,
            commands::background::listens_for_quit,
            commands::background::quit_taken,
            commands::background::saved_for_end,
            commands::background::restart_app,
            commands::report::report_page_fault,
            commands::report::installation_id,
            commands::report::renew_installation_id,
        ];

        let result = builder
            .manage(Background::new())
            .plugin(tauri_plugin_dialog::init())
            .plugin(tauri_plugin_curia::init())
            .plugin(tauri_plugin_keyring::init())
            // Only Folium itself uses it: no capability gives the page a permission of it.
            .plugin(tauri_plugin_deep_link::init())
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
                AppSetup::new(app.handle().clone()).run(app).map_err(|e| {
                    // Tauri ends the process with a panic, which no log holds.
                    curia::error!("the app did not start", { "error": format!("{e:#}") });
                    e.into()
                })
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
                    PreviewPhone::on_screen(false);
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
                    PreviewApple::left();
                    if let Some(state) = handle.try_state::<AppState>() {
                        state.backgrounded();
                    }
                }
                // Not in a start in the background: the app counts as away until it is seen.
                #[cfg(target_os = "ios")]
                RunEvent::Ready => {
                    PreviewApple::shown();
                }
                // After a panel over the app closes, iOS tells only that the app has the focus.
                #[cfg(target_os = "ios")]
                RunEvent::WindowEvent {
                    event: tauri::WindowEvent::Focused(true),
                    ..
                } => {
                    if PreviewApple::shown()
                        && let Some(state) = handle.try_state::<AppState>()
                    {
                        state.resumed();
                    }
                }
                #[cfg(mobile)]
                RunEvent::WindowEvent {
                    event: tauri::WindowEvent::Resumed,
                    ..
                } => {
                    #[cfg(target_os = "android")]
                    PreviewPhone::on_screen(true);
                    #[cfg(target_os = "ios")]
                    PreviewApple::entered();
                    if let Some(state) = handle.try_state::<AppState>() {
                        state.resumed();
                    }
                }
                #[cfg(target_os = "macos")]
                RunEvent::Opened { urls } => FileDoor::opened(handle, &urls),
                // A click on the icon in the Dock.
                #[cfg(target_os = "macos")]
                RunEvent::Reopen { .. } => Background::show(handle),
                RunEvent::Exit => {
                    // A quit can come within the second that the write waits.
                    #[cfg(desktop)]
                    if let Some(keeper) = handle.try_state::<Arc<PlaceKeeper>>() {
                        keeper.keep_now();
                    }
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
