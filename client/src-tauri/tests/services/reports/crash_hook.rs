use std::panic;
use std::sync::Arc;

use folium_lib::services::reports::{CrashHook, DeviceFacts, ReportKeys, ReportService};
use tempfile::TempDir;

// A device where a crash of this process goes into its data folder.
struct Device {
    _data: TempDir,
    reports: Arc<ReportService>,
}

impl Device {
    fn new() -> Self {
        let data = tempfile::tempdir().unwrap();
        let reports = Arc::new(ReportService::new(
            data.path().to_path_buf(),
            DeviceFacts::current(),
            &Self::keys(),
        ));
        CrashHook::install(reports.clone());
        Self {
            _data: data,
            reports,
        }
    }

    // Made-up keys of a service that is never asked.
    fn keys() -> ReportKeys {
        ReportKeys::new(Some("http://madeup@127.0.0.1:9/1".to_string()), None, None)
    }

    // A fault in the middle of a letter, whose message quotes the text.
    fn crash() -> u32 {
        let text = String::from("éclair in the garden");
        let mut line = 0;
        let caught = panic::catch_unwind(panic::AssertUnwindSafe(|| {
            line = line!() + 1;
            let _ = &text[..1];
        }));
        assert!(caught.is_err());
        line
    }

    fn files(&self) -> Vec<String> {
        self.reports
            .report_box()
            .waiting()
            .iter()
            .map(|report| String::from_utf8(report.bytes().unwrap()).unwrap())
            .collect()
    }
}

#[test]
fn a_panic_that_quotes_a_note_keeps_only_its_place() {
    let device = Device::new();

    let line = Device::crash();

    let files = device.files();
    assert_eq!(files.len(), 1);
    let file = &files[0];
    for hidden in [
        "clair",
        "garden",
        "byte index",
        "char boundary",
        "Users",
        ".cargo",
        env!("CARGO_MANIFEST_DIR"),
    ] {
        assert!(!file.contains(hidden), "{hidden}: {file}");
    }
    assert!(
        file.contains("\"filename\":\"client/src-tauri/tests/services/reports/crash_hook.rs\""),
        "{file}"
    );
    assert!(file.contains(&format!("\"lineno\":{line}")), "{file}");
    assert!(file.contains("\"level\":\"fatal\""), "{file}");
    assert!(file.contains("\"type\":\"panic\""), "{file}");
    assert!(file.contains("\"debug_meta\""), "{file}");
    // The frames end where the panic began, before the work of the hook.
    assert!(!file.contains("report_service.rs"), "{file}");
}

#[test]
fn the_same_place_is_reported_once_a_day() {
    let device = Device::new();

    Device::crash();
    Device::crash();

    assert_eq!(device.files().len(), 1);
}

#[test]
fn with_crash_reports_off_nothing_is_written() {
    let device = Device::new();
    device.reports.set_crash_reports(false);

    Device::crash();
    device
        .reports
        .logged_error(r"client\src-tauri\src\app_setup.rs", 7);

    assert!(device.files().is_empty());
}

#[test]
fn a_panic_of_another_thread_is_reported_too() {
    let device = Device::new();

    let ended = std::thread::spawn(|| panic!("the roses of Robin")).join();

    assert!(ended.is_err());
    let files = device.files();
    assert_eq!(files.len(), 1);
    assert!(!files[0].contains("roses"), "{}", files[0]);
}
