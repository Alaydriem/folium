use tauri::{AppHandle, Manager};
use tauri_plugin_curia::curia;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{PBT_APMSUSPEND, WM_POWERBROADCAST};

use crate::app_state::AppState;

// A PC that goes to sleep counts as leaving: what waits gets its version at once.
pub struct PowerWatch;

impl PowerWatch {
    // Not the number of the watch for the end of a session, which is on the same window.
    const ID: usize = 0x464F4D;

    pub(crate) fn watch(app: &AppHandle) {
        let Some(Ok(main)) = app.get_webview_window("main").map(|window| window.hwnd()) else {
            curia::warn!("the sleep of the computer is not watched");
            return;
        };
        // The window lives as long as the process, and so does the handle that it is given.
        let data = Box::into_raw(Box::new(app.clone())) as usize;
        let watched =
            unsafe { SetWindowSubclass(HWND(main.0), Some(Self::messages), Self::ID, data) };
        if !watched.as_bool() {
            curia::warn!("the sleep of the computer is not watched");
        }
    }

    pub fn suspends(message: u32, wparam: usize) -> bool {
        message == WM_POWERBROADCAST && wparam == PBT_APMSUSPEND as usize
    }

    unsafe extern "system" fn messages(
        window: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        data: usize,
    ) -> LRESULT {
        if Self::suspends(message, wparam.0) {
            let app = unsafe { &*(data as *const AppHandle) };
            if let Some(state) = app.try_state::<AppState>() {
                state.sync.note_left(None);
            }
        }
        unsafe { DefSubclassProc(window, message, wparam, lparam) }
    }
}
