use std::fs;

use folium_lib::services::reports::{BoxKind, ReportBox};
use tempfile::TempDir;

struct Waiting {
    data: TempDir,
}

impl Waiting {
    fn new() -> Self {
        Self {
            data: tempfile::tempdir().unwrap(),
        }
    }

    // As after a new start of the app.
    fn report_box(&self) -> ReportBox {
        ReportBox::new(self.data.path().to_path_buf())
    }

    fn texts(&self) -> Vec<String> {
        self.report_box()
            .waiting()
            .iter()
            .map(|report| String::from_utf8(report.bytes().unwrap()).unwrap())
            .collect()
    }
}

#[test]
fn the_twenty_first_report_replaces_the_oldest() {
    let waiting = Waiting::new();
    let reports = waiting.report_box();

    for number in 1..=21 {
        let kind = if number % 2 == 0 {
            BoxKind::Usage
        } else {
            BoxKind::Crash
        };
        reports.put(kind, number.to_string().as_bytes()).unwrap();
    }

    let expected: Vec<String> = (2..=21).map(|number| number.to_string()).collect();
    assert_eq!(waiting.texts(), expected);
}

#[test]
fn a_sent_report_and_a_cleared_kind_are_gone() {
    let waiting = Waiting::new();
    let reports = waiting.report_box();
    reports.put(BoxKind::Crash, b"first").unwrap();
    reports.put(BoxKind::Usage, b"used").unwrap();
    reports.put(BoxKind::Crash, b"second").unwrap();

    reports.done(&reports.waiting()[0]);
    assert_eq!(waiting.texts(), ["used", "second"]);

    reports.clear(BoxKind::Crash);
    assert_eq!(waiting.texts(), ["used"]);
}

// The clock was set back after these were written, so their names are later than any new one.
#[test]
fn a_report_written_after_the_clock_went_back_is_not_removed_at_once() {
    let waiting = Waiting::new();
    let folder = waiting.data.path().join("reports").join("waiting");
    fs::create_dir_all(&folder).unwrap();
    for number in 1..=20 {
        let name = format!("9{number:029}-later.crash");
        fs::write(folder.join(name), number.to_string()).unwrap();
    }

    waiting.report_box().put(BoxKind::Crash, b"new").unwrap();

    let texts = waiting.texts();
    assert_eq!(texts.len(), 20);
    assert_eq!(texts[0], "new");
    assert_eq!(texts[1], "2");
}

// The system can end the app while a report is written.
#[test]
fn a_cleared_kind_takes_the_half_written_files_too() {
    let waiting = Waiting::new();
    let reports = waiting.report_box();
    reports.put(BoxKind::Usage, b"used").unwrap();
    let folder = waiting.data.path().join("reports").join("waiting");
    let half = folder.join(".folium-tmp-made-up");
    fs::write(&half, b"half a report").unwrap();

    reports.clear(BoxKind::Crash);

    assert!(!half.exists());
    assert_eq!(waiting.texts(), ["used"]);
}
