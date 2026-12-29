use tauri::menu::{ContextMenu, Menu};
use tauri::tray::TrayIcon;
use tauri_plugin_curia::curia;
use windows::Win32::Foundation::{HANDLE, HWND};
use windows::Win32::UI::WindowsAndMessaging::SetPropW;
use windows::core::w;

// In a test build a run can read the menu of the icon with no menu on the screen, which would
// take the keyboard from the person: the icon window holds the handle of its menu.
pub(super) struct TestMenu;

impl TestMenu {
    // A run on a desktop with no taskbar. The system cannot take an icon there.
    const QUIET: &str = "FOLIUM_E2E_QUIET";

    pub(super) fn quiet() -> bool {
        std::env::var_os(Self::QUIET).is_some()
    }

    pub(super) fn note(icon: &TrayIcon, menu: &Menu<tauri::Wry>) {
        let noted = menu.hpopupmenu().and_then(|handle| {
            icon.with_inner_tray_icon(move |inner| {
                let window = HWND(inner.window_handle() as _);
                let handle = Some(HANDLE(handle as _));
                unsafe { SetPropW(window, w!("FoliumTestMenu"), handle) }
            })
        });
        if !matches!(noted, Ok(Ok(()))) {
            curia::warn!("the menu of the icon was not noted for the test");
        }
    }
}
