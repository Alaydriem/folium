use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::AppHandle;
use tauri_plugin_curia::curia;
use tauri_plugin_deep_link::DeepLinkExt;

use super::LinkRequest;
#[cfg(desktop)]
use crate::tray::Background;

// Where the links of the system come in.
pub struct LinkDoor;

impl LinkDoor {
    pub(crate) fn open(app: &AppHandle) {
        let heard = Arc::new(AtomicBool::new(false));
        let told = heard.clone();
        let handle = app.clone();
        app.deep_link().on_open_url(move |event| {
            told.store(true, Ordering::SeqCst);
            for url in event.urls() {
                Self::came(&handle, url.to_string());
            }
        });
        // The link that started Folium. Android can tell of it in both ways, and then the one
        // that was heard counts.
        match app.deep_link().get_current() {
            Ok(Some(urls)) if !heard.load(Ordering::SeqCst) => {
                for url in urls {
                    Self::came(app, url.to_string());
                }
            }
            Ok(_) => {}
            Err(_) => curia::warn!("the link that started Folium was not read"),
        }
    }

    // Whether a start is one link and nothing more. The link package writes any other argument
    // into the log, and that can be the path of a file.
    pub fn is_link_start(arguments: &[String]) -> bool {
        matches!(arguments, [_, link] if link
            .get(..7)
            .is_some_and(|scheme| scheme.eq_ignore_ascii_case("folium:")))
    }

    // A test copy or a development run would take from the person what the real one has.
    #[cfg(any(windows, target_os = "linux"))]
    pub(crate) fn may_register() -> bool {
        !cfg!(feature = "test-instance") && !tauri::is_dev()
    }

    // Windows and Linux learn of the scheme from the program itself. The other systems have it
    // from the app file.
    pub(crate) fn register(app: &AppHandle) {
        #[cfg(any(windows, target_os = "linux"))]
        if Self::may_register() && app.deep_link().register_all().is_err() {
            curia::warn!("Folium could not register its links");
        }
        #[cfg(not(any(windows, target_os = "linux")))]
        let _ = app;
    }

    fn came(app: &AppHandle, link: String) {
        // macOS tells of files here too, and those are not links.
        if link.starts_with("file:") {
            return;
        }
        LinkRequest::put(link);
        #[cfg(desktop)]
        Background::show(app);
        #[cfg(mobile)]
        let _ = app;
    }
}
