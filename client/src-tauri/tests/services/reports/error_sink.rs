use folium_lib::logging::LogSinkType;
use folium_lib::services::reports::{ErrorSink, ReportKeys, ReportService};
use tauri_plugin_curia::curia::{Fields, Level, LogEvent, Sink};
use tempfile::TempDir;

struct Log;

impl Log {
    fn event(target: &str, level: Level, file: &str, line: u32) -> LogEvent {
        let mut fields = Fields::new();
        fields.insert("error", r"no note C:\Users\robin\garden\roses.md");
        LogEvent {
            level,
            target: target.to_string(),
            message: "the roses of Robin could not be saved".to_string(),
            fields,
            timestamp: chrono::Utc::now(),
            file: Some(file.to_string()),
            line: Some(line),
        }
    }

    fn own(line: u32) -> LogEvent {
        let file = r"client\src-tauri\src\services\files\file_service.rs";
        Self::event("folium_lib::services::files", Level::Error, file, line)
    }

    fn emit(event: &LogEvent) {
        LogSinkType::Errors(ErrorSink::new()).emit(event);
    }

    fn files() -> Vec<String> {
        ReportService::installed()
            .unwrap()
            .report_box()
            .waiting()
            .iter()
            .map(|report| String::from_utf8(report.bytes().unwrap()).unwrap())
            .collect()
    }

    // The data folder of this process. The panic hook and the sink keep to it until the end.
    fn install() -> TempDir {
        let data = tempfile::tempdir().unwrap();
        let keys = ReportKeys::new(Some("http://madeup@127.0.0.1:9/1".to_string()), None, None);
        ReportService::install(data.path().to_path_buf(), &keys);
        data
    }
}

#[test]
fn a_logged_error_keeps_its_file_and_line_and_loses_words_and_fields() {
    // Before the data folder is known, an error does nothing.
    Log::emit(&Log::own(5));
    let _data = Log::install();

    Log::emit(&Log::own(12));
    Log::emit(&Log::own(12));

    let files = Log::files();
    assert_eq!(files.len(), 1);
    let file = &files[0];
    for hidden in [
        "roses",
        "Robin",
        "robin",
        "garden",
        "could not",
        "folium_lib::",
    ] {
        assert!(!file.contains(hidden), "{hidden}: {file}");
    }
    assert!(
        file.contains("\"filename\":\"client/src-tauri/src/services/files/file_service.rs\""),
        "{file}"
    );
    assert!(file.contains("\"lineno\":12"), "{file}");
    assert!(!file.contains("\"model\""), "{file}");
}

#[test]
fn only_an_error_of_the_code_of_folium_is_reported() {
    let _data = Log::install();
    let registry = r"C:\Users\robin\.cargo\registry\src\index\hyper-1.0.0\src\lib.rs";

    Log::emit(&Log::event("hyper::client", Level::Error, registry, 3));
    Log::emit(&Log::event("webview", Level::Error, "app.js", 3));
    Log::emit(&Log::event(
        "folium_lib::app_setup",
        Level::Warn,
        r"client\src-tauri\src\app_setup.rs",
        3,
    ));

    assert!(Log::files().is_empty());
}
