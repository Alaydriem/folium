use tauri_plugin_curia::curia::{Level, LogEvent, Sink};

use super::ReportService;

// The sink of the logger that makes a report of each error of Folium's own code. It must never
// log, or it would call itself.
#[derive(Default)]
pub struct ErrorSink;

impl ErrorSink {
    // The crates of this repository. A log call of a library says nothing about Folium.
    const OWN: [&'static str; 5] = [
        "folium",
        "folium_lib",
        "common",
        "tauri_plugin_page_picture",
        "tauri_plugin_phone_sync",
    ];

    pub fn new() -> Self {
        Self
    }
}

impl Sink for ErrorSink {
    fn level(&self) -> Level {
        Level::Error
    }

    // Before the data folder is known there is no service, and the error is not kept.
    fn emit(&self, event: &LogEvent) {
        let krate = event.target.split("::").next().unwrap_or_default();
        if event.level == Level::Error
            && Self::OWN.contains(&krate)
            && let (Some(file), Some(line)) = (&event.file, event.line)
            && let Some(reports) = ReportService::installed()
        {
            reports.logged_error(file, line);
        }
    }
}
