struct BuildScript;

impl BuildScript {
    // Each app command. A window can call one only when a capability allows it, so a window
    // that shows an artifact calls none.
    const COMMANDS: &[&str] = &[
        "list_repos",
        "add_repo",
        "list_waiting_repos",
        "remove_waiting_repo",
        "look_at_folder",
        "notebook_place",
        "cancel_clone",
        "remove_repo",
        "update_repo",
        "set_repo_token",
        "repo_address",
        "set_repo_address",
        "get_app_settings",
        "set_app_settings",
        "git_identity",
        "list_tree",
        "count_notes",
        "open_document",
        "save_document",
        "merge_document",
        "create_note",
        "create_folder",
        "create_idea",
        "add_attachment",
        "add_file",
        "add_folder",
        "rename_preview",
        "rename_entry",
        "duplicate_entry",
        "delete_entry",
        "reveal_entry",
        "open_external",
        "open_with",
        "text_head",
        "list_trash",
        "restore_trash",
        "note_links",
        "resolve_link",
        "append_link",
        "link_to",
        "take_open_link",
        "find_link",
        "take_open_files",
        "watch_outside",
        "outside_file",
        "choose_markdown_app",
        "get_graph",
        "get_graph_layout",
        "set_graph_layout",
        "look_get",
        "look_set_folder",
        "look_set_pin",
        "look_set_cover",
        "look_mark_set",
        "look_choose_set_cover",
        "search",
        "join_relay",
        "leave_relay",
        "relay_state",
        "relay_device_code",
        "sync_now",
        "connect_sync",
        "cancel_connect",
        "get_sync_state",
        "get_sync_trouble",
        "take_open_sync",
        "ask_notices",
        "answer_deletions",
        "answer_conflict",
        "list_hidden",
        "keep_hidden",
        "sync_history",
        "history_change",
        "note_dates",
        "note_versions",
        "note_version",
        "bring_back_version",
        "undo_bring_back",
        "restore_version",
        "note_left",
        "note_opened",
        "note_read",
        "note_change_text",
        "bring_back_read_text",
        "undo_read_text",
        "list_artifacts",
        "artifact_access",
        "artifact_preview",
        "past_page",
        "past_picture",
        "restart_needed",
        "artifact_storage_get",
        "artifact_storage_set",
        "artifact_storage_all",
        "artifact_storage_clear",
        "file_url",
        "load_remote_image",
        "window_stays",
        "hide_window",
        "show_window",
        "quit_app",
        "listens_for_quit",
        "quit_taken",
        "saved_for_end",
        "restart_app",
    ];

    fn run() {
        Self::refuse_test_root();
        Self::bake_commit();
        Self::bake_build_number();
        Self::bake_report_keys();

        if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
            Self::sync_android_main_activity();
        }

        Self::build_app();
    }

    // A program for people must not trust the certificate of a test server.
    fn refuse_test_root() {
        println!("cargo:rerun-if-env-changed=FOLIUM_TEST_ROOT");
        let release = std::env::var("PROFILE").as_deref() != Ok("debug");
        if release && std::env::var_os("FOLIUM_TEST_ROOT").is_some() {
            panic!("FOLIUM_TEST_ROOT is only for a debug build. Unset it for a release build.");
        }
    }

    fn build_app() {
        let manifest = tauri_build::AppManifest::new().commands(Self::COMMANDS);
        let attributes = tauri_build::Attributes::new().app_manifest(manifest);
        if let Err(e) = tauri_build::try_build(attributes) {
            panic!("the Tauri build step failed: {e:#}");
        }
    }

    // A repository with no commit yet has no HEAD to name.
    fn bake_commit() {
        let commit = std::process::Command::new("git")
            .args(["rev-parse", "--short", "HEAD"])
            .output()
            .ok()
            .filter(|output| output.status.success())
            .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
            .unwrap_or_else(|| "none".to_string());

        println!("cargo:rustc-env=BUILD_COMMIT={commit}");
        println!("cargo:rerun-if-changed=../../.git/HEAD");
    }

    fn bake_build_number() {
        println!("cargo:rerun-if-env-changed=APP_BUILD_NUMBER");
        if let Ok(number) = std::env::var("APP_BUILD_NUMBER") {
            println!("cargo:rustc-env=APP_BUILD_NUMBER={number}");
        }
    }

    // A test build reads none of them. A value is one line, so that it adds no other line here.
    fn bake_report_keys() {
        for name in ["SENTRY_DSN", "POSTHOG_KEY", "POSTHOG_HOST"] {
            println!("cargo:rerun-if-env-changed={name}");
            if let Ok(value) = std::env::var(name)
                && !value.is_empty()
                && !value.contains(['\r', '\n'])
            {
                println!("cargo:rustc-env={name}={value}");
            }
        }
    }

    // gen/android is made by `tauri android init` and is not in git, so the tracked activity
    // is written over the generated one before Gradle compiles.
    fn sync_android_main_activity() {
        let source = std::path::Path::new("android/MainActivity.kt");
        let target = std::path::Path::new(
            "gen/android/app/src/main/java/com/alaydriem/folium/MainActivity.kt",
        );

        println!("cargo:rerun-if-changed={}", source.display());

        if !target.parent().is_some_and(|parent| parent.exists()) {
            return;
        }

        if let Err(e) = std::fs::copy(source, target) {
            println!("cargo:warning=failed to write {}: {e}", target.display());
        }
    }
}

fn main() {
    BuildScript::run();
}
