use std::net::TcpListener;
use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use common::structs::AppSettings;
use folium_lib::services::reports::{BoxKind, DeviceFacts, ReportKeys, ReportService, SendTimes};
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio_util::sync::CancellationToken;

use super::report_server::ReportServer;

const USAGE: &[u8] = br#"{"event":"AppUsed","distinct_id":"made-up-id","timestamp":"2027-01-01T10:00:00Z","properties":{"system":"Windows"}}"#;

// The data folder of one device, which holds over a restart.
struct Device {
    data: TempDir,
}

impl Device {
    fn new() -> Self {
        Self {
            data: tempfile::tempdir().unwrap(),
        }
    }

    // One run of the app, with keys for a service on this device.
    fn start(&self, port: u16) -> Arc<ReportService> {
        self.start_with(ReportKeys::new(
            Some(format!("http://madeupkey@127.0.0.1:{port}/7")),
            Some("phc_madeup".to_string()),
            Some(format!("http://127.0.0.1:{port}")),
        ))
    }

    fn start_with(&self, keys: ReportKeys) -> Arc<ReportService> {
        Arc::new(ReportService::new(
            self.path().to_path_buf(),
            DeviceFacts::current(),
            &keys,
        ))
    }

    fn path(&self) -> &Path {
        self.data.path()
    }

    fn settings(crash_reports: bool, usage_data: Option<bool>) -> AppSettings {
        AppSettings {
            crash_reports,
            usage_data,
            ..AppSettings::default()
        }
    }

    // Both switches on.
    fn all() -> AppSettings {
        Self::settings(true, Some(true))
    }

    fn crash(reports: &ReportService, line: u32) {
        reports.logged_error("client/src-tauri/src/app_setup.rs", line);
    }

    fn waits(reports: &ReportService, kind: BoxKind) -> usize {
        reports
            .report_box()
            .waiting()
            .iter()
            .filter(|report| report.kind() == kind)
            .count()
    }

    // A port where nothing listens.
    fn closed_port() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    }

    async fn until(done: impl Fn() -> bool) {
        tokio::time::timeout(Duration::from_secs(10), async {
            while !done() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("it did not happen");
    }
}

#[tokio::test]
async fn a_waiting_crash_is_sent_after_the_next_start() {
    let device = Device::new();
    let server = ReportServer::status("200 OK");
    let first = device.start(server.port());
    first.follow(&Device::all());
    Device::crash(&first, 1);
    let file = first.report_box().waiting()[0].bytes().unwrap();
    assert!(server.seen().is_empty());

    let next = device.start(server.port());
    next.follow(&Device::all());
    next.send_waiting().await;
    next.send_waiting().await;

    let seen = server.seen();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].line(), "POST /api/7/envelope/ HTTP/1.1");
    let auth = seen[0].header("x-sentry-auth").unwrap();
    assert!(auth.starts_with("Sentry "), "{auth}");
    assert!(auth.contains("sentry_key=madeupkey"), "{auth}");
    let agent = format!("Folium/{}", env!("CARGO_PKG_VERSION"));
    assert_eq!(seen[0].header("user-agent"), Some(agent.as_str()));
    assert_eq!(seen[0].header("cookie"), None);
    assert_eq!(seen[0].body.as_bytes(), file);
    let event: Value = serde_json::from_str(seen[0].body.lines().nth(2).unwrap()).unwrap();
    assert_eq!(event["sdk"]["settings"]["infer_ip"], "never");
    assert_eq!(event["user"].as_object().unwrap().len(), 1);
    assert_eq!(Device::waits(&next, BoxKind::Crash), 0);
}

#[tokio::test]
async fn a_usage_event_goes_to_posthog_with_no_person_and_no_place() {
    let device = Device::new();
    let server = ReportServer::status("200 OK");
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    reports.keep_usage(USAGE);

    reports.send_waiting().await;

    let seen = server.seen();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].line(), "POST /batch/ HTTP/1.1");
    assert_eq!(seen[0].header("content-type"), Some("application/json"));
    let body: Value = serde_json::from_str(&seen[0].body).unwrap();
    assert_eq!(
        body,
        json!({
            "api_key": "phc_madeup",
            "batch": [{
                "event": "AppUsed",
                "distinct_id": "made-up-id",
                "timestamp": "2027-01-01T10:00:00Z",
                "properties": {
                    "system": "Windows",
                    "$process_person_profile": false,
                    "$geoip_disable": true,
                },
            }],
        })
    );
    assert_eq!(Device::waits(&reports, BoxKind::Usage), 0);
}

#[tokio::test]
async fn nothing_is_sent_before_the_settings_are_known() {
    let device = Device::new();
    let server = ReportServer::status("200 OK");
    let reports = device.start(server.port());
    Device::crash(&reports, 1);

    reports.send_waiting().await;

    assert!(server.seen().is_empty());
    assert_eq!(Device::waits(&reports, BoxKind::Crash), 1);
}

#[tokio::test]
async fn without_a_network_it_stays_and_goes_later() {
    let device = Device::new();
    let offline = device.start(Device::closed_port());
    offline.follow(&Device::all());
    Device::crash(&offline, 1);

    offline.send_waiting().await;

    assert_eq!(Device::waits(&offline, BoxKind::Crash), 1);
    let server = ReportServer::status("200 OK");
    let online = device.start(server.port());
    online.follow(&Device::all());
    online.send_waiting().await;
    assert_eq!(server.seen().len(), 1);
    assert_eq!(Device::waits(&online, BoxKind::Crash), 0);
}

#[tokio::test]
async fn a_refused_report_is_not_sent_again() {
    let device = Device::new();
    let server = ReportServer::status("400 Bad Request");
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);

    reports.send_waiting().await;
    reports.send_waiting().await;

    assert_eq!(server.seen().len(), 1);
    assert_eq!(Device::waits(&reports, BoxKind::Crash), 0);
}

#[tokio::test]
async fn a_busy_service_is_asked_later() {
    let device = Device::new();
    let server = ReportServer::answering(|number| {
        let line = if number == 0 {
            "429 Too Many Requests"
        } else {
            "200 OK"
        };
        line.to_string()
    });
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);
    Device::crash(&reports, 2);
    reports.keep_usage(USAGE);

    reports.send_waiting().await;

    // The second crash waits too, and the other service still gets its event.
    let lines: Vec<String> = server.seen().iter().map(|r| r.line().to_string()).collect();
    assert_eq!(
        lines,
        ["POST /api/7/envelope/ HTTP/1.1", "POST /batch/ HTTP/1.1"]
    );
    assert_eq!(Device::waits(&reports, BoxKind::Crash), 2);
    reports.send_waiting().await;
    assert_eq!(server.seen().len(), 4);
    assert_eq!(Device::waits(&reports, BoxKind::Crash), 0);
}

#[tokio::test]
async fn off_deletes_what_waits() {
    let device = Device::new();
    let server = ReportServer::status("200 OK");
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);
    reports.keep_usage(USAGE);

    // The next start, with both turned off. A person who was not asked counts as no.
    let next = device.start(server.port());
    next.follow(&Device::settings(false, None));
    // At once: a run with no window never sends, so it cannot leave this to a send.
    assert!(next.report_box().waiting().is_empty());
    next.send_waiting().await;
    Device::crash(&next, 2);
    next.keep_usage(USAGE);
    next.send_waiting().await;

    assert!(server.seen().is_empty());
    assert!(next.report_box().waiting().is_empty());
}

#[tokio::test]
async fn off_holds_before_the_save_and_when_the_save_fails() {
    let device = Device::new();
    let reports = device.start(Device::closed_port());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);
    reports.keep_usage(USAGE);

    let answer = reports
        .change(&Device::settings(false, Some(false)), async {
            // Already while the save runs.
            Device::crash(&reports, 2);
            reports.keep_usage(USAGE);
            assert!(reports.report_box().waiting().is_empty());
            Err("the disk is full")
        })
        .await;

    assert_eq!(answer.unwrap_err(), "the disk is full");
    Device::crash(&reports, 3);
    reports.keep_usage(USAGE);
    assert!(reports.report_box().waiting().is_empty());
}

#[tokio::test]
async fn on_holds_only_after_the_save_worked() {
    let device = Device::new();
    let reports = device.start(Device::closed_port());
    reports.follow(&Device::settings(false, Some(false)));

    let failed = reports
        .change(&Device::all(), async {
            reports.keep_usage(USAGE);
            Err("the disk is full")
        })
        .await;
    assert!(failed.is_err());
    Device::crash(&reports, 1);
    reports.keep_usage(USAGE);
    assert!(reports.report_box().waiting().is_empty());

    let saved = reports
        .change(&Device::all(), async { Ok::<_, &str>(Device::all()) })
        .await;
    assert!(saved.is_ok());
    Device::crash(&reports, 2);
    reports.keep_usage(USAGE);
    assert_eq!(reports.report_box().waiting().len(), 2);
}

#[tokio::test]
async fn a_key_with_space_around_it_works() {
    let device = Device::new();
    let server = ReportServer::status("200 OK");
    let reports = device.start_with(ReportKeys::new(
        Some(format!(" http://madeupkey@127.0.0.1:{}/7\n", server.port())),
        Some("phc_madeup\r\n".to_string()),
        Some(format!("http://127.0.0.1:{}/ \n", server.port())),
    ));
    reports.follow(&Device::all());
    Device::crash(&reports, 1);
    reports.keep_usage(USAGE);

    reports.send_waiting().await;

    let seen = server.seen();
    assert_eq!(seen.len(), 2);
    assert_eq!(seen[0].line(), "POST /api/7/envelope/ HTTP/1.1");
    assert_eq!(seen[1].line(), "POST /batch/ HTTP/1.1");
    let body: Value = serde_json::from_str(&seen[1].body).unwrap();
    assert_eq!(body["api_key"], "phc_madeup");
}

#[tokio::test]
async fn a_host_that_is_no_https_address_gets_nothing() {
    for (host, kept) in [
        ("us.i.reports.example", 0),
        ("reports.example:443", 0),
        ("http://reports.example", 0),
        ("ftp://reports.example", 0),
        ("https://reports.example", 1),
    ] {
        let device = Device::new();
        let reports = device.start_with(ReportKeys::new(
            None,
            Some("phc_madeup".to_string()),
            Some(host.to_string()),
        ));
        reports.follow(&Device::all());

        reports.keep_usage(USAGE);

        assert_eq!(Device::waits(&reports, BoxKind::Usage), kept, "{host}");
    }
}

#[tokio::test]
async fn one_switch_leaves_the_other_kind() {
    let device = Device::new();
    let server = ReportServer::status("200 OK");
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);
    reports.keep_usage(USAGE);

    reports.follow(&Device::settings(true, Some(false)));
    reports.send_waiting().await;

    let seen = server.seen();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].line(), "POST /api/7/envelope/ HTTP/1.1");
}

#[tokio::test]
async fn off_during_a_send_sends_no_more() {
    let device = Device::new();
    let held: Arc<OnceLock<Arc<ReportService>>> = Arc::new(OnceLock::new());
    let switch = held.clone();
    // The person turns both off while the first report is on its way.
    let server = ReportServer::answering(move |_| {
        if let Some(reports) = switch.get() {
            reports.follow(&Device::settings(false, Some(false)));
        }
        "200 OK".to_string()
    });
    let reports = device.start(server.port());
    let _ = held.set(reports.clone());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);
    Device::crash(&reports, 2);
    reports.keep_usage(USAGE);

    reports.send_waiting().await;

    assert_eq!(server.seen().len(), 1);
    assert!(reports.report_box().waiting().is_empty());
}

#[tokio::test]
async fn without_a_key_nothing_is_sent() {
    let device = Device::new();
    let reports = device.start_with(ReportKeys::new(
        None,
        Some(String::new()),
        Some("http://127.0.0.1:9".to_string()),
    ));
    reports.follow(&Device::all());

    Device::crash(&reports, 1);
    reports.keep_usage(USAGE);

    assert!(reports.report_box().waiting().is_empty());
}

#[tokio::test]
async fn a_redirect_is_not_followed() {
    let device = Device::new();
    let other = ReportServer::status("200 OK");
    let place = format!("http://127.0.0.1:{}/api/7/envelope/", other.port());
    let server =
        ReportServer::answering(move |_| format!("307 Temporary Redirect\r\nLocation: {place}"));
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);

    reports.send_waiting().await;

    assert_eq!(server.seen().len(), 1);
    assert!(other.seen().is_empty());
    assert_eq!(Device::waits(&reports, BoxKind::Crash), 1);
}

#[tokio::test]
async fn a_report_after_a_new_id_holds_it() {
    let device = Device::new();
    let reports = device.start(Device::closed_port());
    let old = reports.installation().id();

    let new = reports.installation().renew().unwrap();
    Device::crash(&reports, 1);

    let file = String::from_utf8(reports.report_box().waiting()[0].bytes().unwrap()).unwrap();
    assert!(file.contains(&new), "{file}");
    assert!(!file.contains(&old), "{file}");
}

#[tokio::test]
async fn it_sends_after_the_start_and_again_while_something_waits() {
    let device = Device::new();
    let server = ReportServer::answering(|number| {
        let line = if number == 0 {
            "503 Service Unavailable"
        } else {
            "200 OK"
        };
        line.to_string()
    });
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);
    let end = CancellationToken::new();
    let times = SendTimes {
        first: Duration::from_millis(20),
        again: Duration::from_millis(50),
    };
    let sending = tokio::spawn(reports.clone().run(times, end.clone()));

    Device::until(|| Device::waits(&reports, BoxKind::Crash) == 0).await;

    assert_eq!(server.seen().len(), 2);
    end.cancel();
    sending.await.unwrap();
}

#[tokio::test]
async fn a_usage_event_goes_soon_after_it_is_written() {
    let device = Device::new();
    let server = ReportServer::status("200 OK");
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);
    let end = CancellationToken::new();
    let times = SendTimes {
        first: Duration::from_millis(20),
        again: Duration::from_secs(3600),
    };
    let sending = tokio::spawn(reports.clone().run(times, end.clone()));
    Device::until(|| server.seen().len() == 1).await;

    reports.keep_usage(USAGE);

    Device::until(|| server.seen().len() == 2).await;
    end.cancel();
    sending.await.unwrap();
}

#[tokio::test]
async fn a_crash_that_waits_is_sent_at_once_after_the_start() {
    let device = Device::new();
    let server = ReportServer::status("200 OK");
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    reports.panicked(None);
    let end = CancellationToken::new();
    let times = SendTimes {
        first: Duration::from_secs(3600),
        again: Duration::from_secs(3600),
    };
    let sending = tokio::spawn(reports.clone().run(times, end.clone()));

    Device::until(|| Device::waits(&reports, BoxKind::Crash) == 0).await;

    assert_eq!(server.seen().len(), 1);
    end.cancel();
    sending.await.unwrap();
}

#[tokio::test]
async fn an_error_and_a_usage_event_wait_after_the_start() {
    let device = Device::new();
    let server = ReportServer::status("200 OK");
    let reports = device.start(server.port());
    reports.follow(&Device::all());
    Device::crash(&reports, 1);
    reports.keep_usage(USAGE);
    let end = CancellationToken::new();
    let times = SendTimes {
        first: Duration::from_secs(3600),
        again: Duration::from_secs(3600),
    };
    let sending = tokio::spawn(reports.clone().run(times, end.clone()));

    tokio::time::sleep(Duration::from_millis(500)).await;

    assert!(server.seen().is_empty());
    end.cancel();
    sending.await.unwrap();
}

// A test build never uses the keys of the build. Each test runs in a process of its own.
#[cfg(feature = "test-instance")]
#[tokio::test]
async fn a_test_build_sends_only_to_the_address_of_its_variable() {
    let server = ReportServer::status("200 OK");
    let here = format!("http://127.0.0.1:{}", server.port());
    let written = [
        (None, 0),
        (Some(format!("http://localhost:{}", server.port())), 0),
        (Some("https://reports.example.com".to_string()), 0),
        (Some(here), 2),
    ];
    for (address, arrive) in written {
        // SAFETY: this test is the only thread that reads or writes the environment here.
        unsafe {
            match &address {
                Some(address) => std::env::set_var("FOLIUM_TEST_REPORTS", address),
                None => std::env::remove_var("FOLIUM_TEST_REPORTS"),
            }
        }
        let device = Device::new();
        let reports = device.start_with(ReportKeys::baked());
        reports.follow(&Device::all());
        Device::crash(&reports, 1);
        reports.keep_usage(USAGE);

        reports.send_waiting().await;

        assert_eq!(server.seen().len(), arrive, "{address:?}");
        assert!(reports.report_box().waiting().is_empty(), "{address:?}");
    }
}
