use std::ffi::OsStr;

use tauri_plugin_curia::curia;

// One of several test programs that run at the same time, each with folders of its own.
pub struct TestInstance;

impl TestInstance {
    pub const VARIABLE: &str = "FOLIUM_TEST_INSTANCE";
    pub const PORT: &str = "FOLIUM_TEST_PORT";
    pub const ALSO: &str = "FOLIUM_TEST_ALSO";
    // The server on this device that gets the reports. Without it, none are made.
    pub const REPORTS: &str = "FOLIUM_TEST_REPORTS";
    // Made-up words. With them, the app has two faults right after its start: a logged error and a
    // crash of a thread. A run reads their reports.
    pub const FAULT: &str = "FOLIUM_TEST_FAULT";
    // Set, the app hears of no focus of its window, as when Windows gives it none.
    pub const NO_FOCUS: &str = "FOLIUM_TEST_NO_FOCUS";
    const TEST: &str = ".e2e";
    // The probe takes one layer away at a time, to see that the others hold.
    const ALLOWED: [&str; 2] = ["--no-proxy-server", "--ignore-certificate-errors"];

    // Only the identifier of the test program takes a name, so that no name reaches the data of
    // an installed Folium.
    pub fn identifier(written: &str, name: &OsStr) -> Option<String> {
        let name = name.to_str()?;
        let plain = !name.is_empty()
            && name
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        (plain && written.ends_with(Self::TEST)).then(|| format!("{written}.{name}"))
    }

    // The words go into both faults, so that a run can see that no report holds them.
    pub fn fault() {
        let Ok(words) = std::env::var(Self::FAULT) else {
            return;
        };
        curia::error!("a made-up fault for a run", { "error": words.clone() });
        // On a thread of its own, so that the app goes on.
        std::thread::spawn(move || panic!("{words}"));
    }

    pub fn hears_no_focus() -> bool {
        std::env::var_os(Self::NO_FOCUS).is_some()
    }

    // The arguments of the window, with the port that a run drives the page over. WebView2 takes
    // no arguments from the environment of an administrator, as on a build server.
    pub fn browser_arguments(written: &str, port: &OsStr, also: &OsStr) -> Option<String> {
        let port: u16 = port.to_str()?.parse().ok()?;
        let also = also.to_str()?;
        if !also.is_empty() && !Self::ALLOWED.contains(&also) {
            return None;
        }
        // A window that another one covers still draws.
        let made = format!(
            "{written} --remote-debugging-port={port} --disable-backgrounding-occluded-windows {also}"
        );
        Some(made.trim_end().to_string())
    }
}
