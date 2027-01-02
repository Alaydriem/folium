use common::structs::{PageFault, PageFrame};
use folium_lib::services::reports::{DeviceFacts, ReportKeys, ReportService};
use tempfile::TempDir;

// A device that takes the faults of its page.
struct Device {
    _data: TempDir,
    reports: ReportService,
}

impl Device {
    const FILE: &'static str = "http://tauri.localhost/_app/immutable/chunks/B4xq_9-a.js";

    fn new() -> Self {
        let data = tempfile::tempdir().unwrap();
        // Made-up keys of a service that is never asked.
        let keys = ReportKeys::new(Some("http://madeup@127.0.0.1:9/1".to_string()), None, None);
        let reports = ReportService::new(data.path().to_path_buf(), DeviceFacts::current(), &keys);
        Self {
            _data: data,
            reports,
        }
    }

    fn frame(file: &str, column: u32, function: Option<&str>) -> PageFrame {
        PageFrame {
            file: file.to_string(),
            line: 2,
            column,
            function: function.map(str::to_string),
        }
    }

    fn fault(kind: &str, frames: Vec<PageFrame>) -> PageFault {
        PageFault {
            kind: kind.to_string(),
            frames,
        }
    }

    fn files(&self) -> Vec<String> {
        self.reports
            .report_box()
            .waiting()
            .iter()
            .map(|report| String::from_utf8(report.bytes().unwrap()).unwrap())
            .collect()
    }

    // The event of the only report.
    fn event(&self) -> serde_json::Value {
        let files = self.files();
        assert_eq!(files.len(), 1, "{files:?}");
        serde_json::from_str(files[0].lines().nth(2).unwrap()).unwrap()
    }

    fn frames(&self) -> Vec<serde_json::Value> {
        self.event()["exception"]["values"][0]["stacktrace"]["frames"]
            .as_array()
            .unwrap()
            .clone()
    }
}

#[test]
fn a_page_fault_keeps_its_kind_and_places() {
    let device = Device::new();
    let fault = Device::fault(
        "TypeError",
        vec![
            Device::frame(Device::FILE, 1840, Some("Ee")),
            Device::frame(
                "tauri://localhost/_app/immutable/nodes/2.c0de.js",
                77,
                Some("async Object.<anonymous>"),
            ),
        ],
    );

    device.reports.page_fault(&fault);

    let files = device.files();
    println!(
        "fault of the page:\n{fault:#?}\n\nreport in the box:\n{}",
        files[0]
    );
    let event = device.event();
    // A report with no level is an error to the service, and a crash says "fatal".
    assert!(event["level"].is_null(), "{event}");
    assert_eq!(event["exception"]["values"][0]["type"], "TypeError");
    assert!(event["contexts"]["device"]["model"].is_null(), "{event}");
    // The oldest call comes first in a report.
    let frames = device.frames();
    assert_eq!(
        frames[0]["filename"],
        "client/build/_app/immutable/nodes/2.c0de.js"
    );
    assert_eq!(frames[0]["function"], "async Object.<anonymous>");
    assert_eq!(
        frames[1]["filename"],
        "client/build/_app/immutable/chunks/B4xq_9-a.js"
    );
    assert_eq!(frames[1]["function"], "Ee");
    assert_eq!(frames[1]["lineno"], 2);
    assert_eq!(frames[1]["colno"], 1840);
    assert_eq!(frames[1]["in_app"], true);
}

// Only a report of this platform gets its lines named from source maps.
#[test]
fn a_page_fault_is_a_report_of_javascript() {
    let device = Device::new();

    device.reports.page_fault(&Device::fault(
        "TypeError",
        vec![Device::frame(Device::FILE, 1, None)],
    ));

    assert_eq!(device.event()["platform"], "javascript");
}

#[test]
fn a_kind_that_is_not_known_becomes_error() {
    let device = Device::new();

    device.reports.page_fault(&Device::fault(
        "RosesOfRobin",
        vec![Device::frame(Device::FILE, 1, None)],
    ));

    assert_eq!(device.event()["exception"]["values"][0]["type"], "Error");
    assert!(!device.files()[0].contains("Roses"));
}

#[test]
fn a_frame_outside_the_app_is_dropped() {
    let device = Device::new();
    let outside = [
        "http://artifact.localhost/_app/immutable/roses.js",
        "https://example.invalid/_app/immutable/roses.js",
        "http://tauri.localhost/garden/roses.js",
        "http://tauri.localhost/_app/immutable/../../roses.js",
        "http://tauri.localhost/_app/immutable/roses of Robin.js",
        "http://tauri.localhost/_app/immutable/roses.js?note=Robin",
        "http://tauri.localhost/_app/immutable/roses.md",
        r"C:\Users\robin\garden\roses.js",
    ];
    let mut frames: Vec<_> = outside
        .iter()
        .map(|file| Device::frame(file, 1, None))
        .collect();

    device
        .reports
        .page_fault(&Device::fault("Error", frames.clone()));
    assert!(device.files().is_empty());

    frames.push(Device::frame(Device::FILE, 5, None));
    device.reports.page_fault(&Device::fault("Error", frames));

    assert_eq!(device.frames().len(), 1);
    assert!(!device.files()[0].contains("roses"));
}

#[test]
fn a_function_name_that_is_not_plain_is_dropped() {
    let device = Device::new();
    let odd = [
        "the roses of Robin",
        "Object.the roses",
        r"C:\garden\roses",
        "roses.md:3",
        "open [as roses of Robin]",
        "",
    ];
    let frames = odd
        .iter()
        .map(|name| Device::frame(Device::FILE, 1, Some(name)))
        .collect();

    device.reports.page_fault(&Device::fault("Error", frames));

    assert_eq!(device.frames().len(), odd.len());
    for frame in device.frames() {
        assert!(frame["function"].is_null(), "{frame}");
    }
}

#[test]
fn names_that_a_build_tool_makes_are_plain() {
    let device = Device::new();
    let plain = [
        "$t",
        "new Ee",
        "get #size",
        "HTMLButtonElement.<anonymous>",
        "Xe.open [as onclick]",
        "global code",
    ];
    let frames = plain
        .iter()
        .map(|name| Device::frame(Device::FILE, 1, Some(name)))
        .collect();

    device.reports.page_fault(&Device::fault("Error", frames));

    let kept: Vec<_> = device
        .frames()
        .iter()
        .rev()
        .map(|frame| frame["function"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(kept, plain);
}

#[test]
fn one_place_is_reported_once_and_another_column_is_another_place() {
    let device = Device::new();
    let at = |column| Device::fault("Error", vec![Device::frame(Device::FILE, column, None)]);

    device.reports.page_fault(&at(10));
    device.reports.page_fault(&at(10));
    device.reports.page_fault(&at(900));

    let files = device.files();
    assert_eq!(files.len(), 2);
    // A built file has few lines, so the group of a fault also needs the column.
    assert!(files[0].contains("B4xq_9-a.js:2:10\""), "{}", files[0]);
    assert!(files[1].contains("B4xq_9-a.js:2:900\""), "{}", files[1]);
}

#[test]
fn with_crash_reports_off_a_page_fault_is_not_written() {
    let device = Device::new();
    device.reports.set_crash_reports(false);

    device.reports.page_fault(&Device::fault(
        "Error",
        vec![Device::frame(Device::FILE, 1, None)],
    ));

    assert!(device.files().is_empty());
}
