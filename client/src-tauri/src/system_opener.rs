#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;
use std::path::Path;

use tauri::AppHandle;
#[cfg(any(windows, target_os = "macos"))]
use tauri::Manager;
#[cfg(target_os = "macos")]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
#[cfg(windows)]
use windows::Win32::Foundation::{ERROR_CANCELLED, HWND};
#[cfg(windows)]
use windows::Win32::System::Com::{
    COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
};
#[cfg(windows)]
use windows::Win32::UI::Shell::{OAIF_EXEC, OPENASINFO, SHOpenWithDialog};
#[cfg(windows)]
use windows::core::PCWSTR;

// Hands a file to the operating system.
#[derive(Clone)]
pub struct SystemOpener {
    handle: AppHandle,
}

impl SystemOpener {
    // The page of Windows for the default programs, at the entry of Folium.
    #[cfg(windows)]
    const DEFAULT_APPS: &str = "ms-settings:defaultapps?registeredAppUser=Folium";

    pub fn new(handle: AppHandle) -> Self {
        Self { handle }
    }

    // Windows lets only the person choose the program for a file type.
    #[cfg(windows)]
    pub fn choose_markdown_app(&self) -> Result<(), anyhow::Error> {
        Ok(self
            .handle
            .opener()
            .open_url(Self::DEFAULT_APPS, None::<&str>)?)
    }

    #[cfg(not(windows))]
    pub fn choose_markdown_app(&self) -> Result<(), anyhow::Error> {
        anyhow::bail!("not on this system")
    }

    pub fn reveal(&self, path: &Path) -> Result<(), anyhow::Error> {
        Ok(self.handle.opener().reveal_item_in_dir(path)?)
    }

    pub fn open(&self, path: &Path) -> Result<(), anyhow::Error> {
        Ok(self
            .handle
            .opener()
            .open_path(path.to_string_lossy(), None::<&str>)?)
    }

    // Asks the person which program gets the file. It waits for the answer, so never call it on
    // the main thread. A person who closes the window is no error.
    #[cfg(windows)]
    pub fn open_with(&self, path: &Path) -> Result<(), anyhow::Error> {
        let window = self
            .handle
            .get_webview_window("main")
            .ok_or_else(|| anyhow::anyhow!("there is no window"))?;
        let owner = window.hwnd()?.0 as isize;
        let file: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
        // A thread of its own: the window of the system needs COM, set up for one thread.
        std::thread::spawn(move || Self::ask_windows(owner, &file))
            .join()
            .map_err(|_| anyhow::anyhow!("the Open with window failed"))?
    }

    #[cfg(windows)]
    fn ask_windows(owner: isize, file: &[u16]) -> Result<(), anyhow::Error> {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) }.ok()?;
        let info = OPENASINFO {
            pcszFile: PCWSTR(file.as_ptr()),
            pcszClass: PCWSTR::null(),
            oaifInFlags: OAIF_EXEC,
        };
        let owner = HWND(owner as *mut core::ffi::c_void);
        let shown = unsafe { SHOpenWithDialog(Some(owner), &info) };
        unsafe { CoUninitialize() };
        match shown {
            Err(e) if e.code() != ERROR_CANCELLED.to_hresult() => Err(e.into()),
            _ => Ok(()),
        }
    }

    // A Mac has no such window, so the person picks the program in the Applications folder.
    #[cfg(target_os = "macos")]
    pub fn open_with(&self, path: &Path) -> Result<(), anyhow::Error> {
        let window = self
            .handle
            .get_webview_window("main")
            .ok_or_else(|| anyhow::anyhow!("there is no window"))?;
        let chosen = self
            .handle
            .dialog()
            .file()
            .set_directory("/Applications")
            .add_filter("Applications", &["app"])
            .set_parent(&window)
            .blocking_pick_file();
        let Some(program) = chosen else {
            return Ok(());
        };
        let program = program.into_path()?;
        Ok(self
            .handle
            .opener()
            .open_path(path.to_string_lossy(), Some(program.to_string_lossy()))?)
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    pub fn open_with(&self, _path: &Path) -> Result<(), anyhow::Error> {
        anyhow::bail!("not on this system")
    }
}
