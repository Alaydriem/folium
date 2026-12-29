use std::time::Instant;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_curia::curia;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::Threading::{GetCurrentThreadId, SetProcessShutdownParameters};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, EnumThreadWindows, GetClassNameW, MSG, MsgWaitForMultipleObjects, PM_REMOVE,
    PeekMessageW, PostQuitMessage, QS_ALLINPUT, TranslateMessage, WM_CLOSE, WM_ENDSESSION,
    WM_QUERYENDSESSION, WM_QUIT,
};
use windows::core::BOOL;

use super::{Background, SessionSave};

// Windows asks each window before it ends a session, and may end the process as soon as the
// answers are there. It sends no close request, so no question comes: the answer is held until
// the page has saved what it still holds.
pub struct SessionEnd;

impl SessionEnd {
    const ID: usize = 0x464F4C;
    // Asked before the processes of the webview, which have the level that each process gets.
    const LEVEL: u32 = 0x300;
    // The window that the event loop reads the end of a session from, and ends the process for.
    const LOOP: &str = "Tao Thread Event Target";

    pub(crate) fn watch(app: &AppHandle) {
        if let Err(e) = unsafe { SetProcessShutdownParameters(Self::LEVEL, 0) } {
            curia::warn!("the order at a shutdown was not set", { "error": e.to_string() });
        }
        let Some(Ok(main)) = app.get_webview_window("main").map(|window| window.hwnd()) else {
            curia::warn!("the end of a session is not watched");
            return;
        };
        Self::subclass(HWND(main.0), app);
        let mut found = HWND::default();
        unsafe {
            let _ = EnumThreadWindows(
                GetCurrentThreadId(),
                Some(Self::find_loop),
                LPARAM(&mut found as *mut HWND as isize),
            );
        }
        match found.is_invalid() {
            true => curia::warn!("the end of a session is watched in one window only"),
            false => Self::subclass(found, app),
        }
    }

    unsafe extern "system" fn find_loop(window: HWND, found: LPARAM) -> BOOL {
        let mut class = [0u16; 64];
        let length = unsafe { GetClassNameW(window, &mut class) } as usize;
        if String::from_utf16_lossy(&class[..length]) != Self::LOOP {
            return true.into();
        }
        unsafe { *(found.0 as *mut HWND) = window };
        false.into()
    }

    fn subclass(window: HWND, app: &AppHandle) {
        // The window lives as long as the process, and so does the handle that it is given.
        let data = Box::into_raw(Box::new(app.clone())) as usize;
        let watched = unsafe { SetWindowSubclass(window, Some(Self::messages), Self::ID, data) };
        if !watched.as_bool() {
            curia::warn!("the end of a session is not watched");
        }
    }

    unsafe extern "system" fn messages(
        window: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        data: usize,
    ) -> LRESULT {
        let app = unsafe { &*(data as *const AppHandle) };
        match message {
            WM_QUERYENDSESSION => Self::save(app, false),
            WM_ENDSESSION if wparam.0 != 0 => Self::save(app, true),
            WM_ENDSESSION => app.state::<Background>().session.cancelled(),
            // A close during the wait would take the page away before it has saved.
            WM_CLOSE if app.state::<Background>().session.waiting(Instant::now()) => {
                return LRESULT(0);
            }
            _ => {}
        }
        unsafe { DefSubclassProc(window, message, wparam, lparam) }
    }

    fn save(app: &AppHandle, ending: bool) {
        let background = app.state::<Background>();
        if !background.page_takes_quit() || app.get_webview_window("main").is_none() {
            return;
        }
        let Some(wait) = background.session.ask(Instant::now(), ending) else {
            return;
        };
        if wait.tell && app.emit_to("main", "save-requested", wait.round).is_err() {
            return;
        }
        Self::pump(&background.session, wait.deadline);
        if !background.session.done() {
            curia::warn!("the page did not save before the end of the session");
        }
    }

    // The page saves through messages of this thread, so they go on while the answer waits.
    fn pump(session: &SessionSave, deadline: Instant) {
        while !session.done() {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return;
            }
            let mut message = MSG::default();
            unsafe {
                MsgWaitForMultipleObjects(
                    None,
                    false,
                    left.as_millis().min(20) as u32,
                    QS_ALLINPUT,
                );
                // A queue that never runs empty must not hold the answer past the limit.
                while !session.done()
                    && Instant::now() < deadline
                    && PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool()
                {
                    match message.message {
                        // The loop of the app must still get its own end.
                        WM_QUIT => {
                            PostQuitMessage(message.wParam.0 as i32);
                            return;
                        }
                        WM_CLOSE => {}
                        _ => {
                            let _ = TranslateMessage(&message);
                            DispatchMessageW(&message);
                        }
                    }
                }
            }
        }
    }
}
