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
