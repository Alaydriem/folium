// The app needs a window system, so the rule is read in the source.
const SOURCE: &str = include_str!("../src/folium_app.rs");
const ACTIVITY: &str = include_str!("../android/MainActivity.kt");
const SETUP: &str = include_str!("../src/app_setup.rs");

#[test]
fn the_preview_windows_go_with_the_main_window() {
    let rule = SOURCE
        .split("matches!(event, tauri::WindowEvent::Destroyed) && window.label() == \"main\"")
        .nth(1)
        .expect("a rule for the end of the main window");
    let block = rule.split('}').next().unwrap_or_default();

    assert!(block.contains("PreviewWindow::destroy_all(window.app_handle());"));
}

// The run event with this name comes only from a loop that waits, never from a phone.
#[test]
fn a_return_on_a_phone_uses_the_window_event() {
    assert!(SOURCE.contains("tauri::WindowEvent::Resumed"));
    assert!(!SOURCE.contains("RunEvent::Resumed"));
}

// A computer keeps the app when its window loses the focus, so nothing hurries there.
#[test]
fn only_a_phone_leaves() {
    let calls: Vec<&str> = SOURCE.split("state.left()").collect();
    assert_eq!(calls.len(), 2);
    let arm = &calls[0][calls[0].rfind("#[cfg(").expect("an arm")..];

    assert!(arm.starts_with("#[cfg(target_os = \"android\")]"), "{arm}");
    assert!(arm.contains("tauri::WindowEvent::Suspended"), "{arm}");
}

// Control Center makes the window inactive, and nothing tells the window when it goes away. As a
// leave it would hold for as long as Folium is open.
#[test]
fn on_ios_only_the_background_is_a_leave() {
    let watch = SETUP
        .split("ScreenWatch::on_leave(")
        .nth(1)
        .expect("a watch");

    assert!(
        watch
            .split("});")
            .next()
            .unwrap_or_default()
            .contains("state.left()")
    );
}

// A closed activity ends the process, and with it a sync that still runs.
#[test]
fn back_on_the_first_screen_does_not_close_folium() {
    assert!(ACTIVITY.contains("moveTaskToBack(true)"));
}
