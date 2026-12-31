mod file_door;
#[cfg(windows)]
mod markdown_files;

use common::structs::AppEvent;
use folium_lib::events::EventBus;
use folium_lib::host::{IosTaskId, JobRuns, LinkRequest};

// iOS code is not built here, so these rules are read in the files.
const PLIST: &str = include_str!("../Info.ios.plist");
const START: &str = include_str!("../src/lib.rs");

fn plist_list(key: &str) -> &'static str {
    PLIST
        .split(&format!("<key>{key}</key>"))
        .nth(1)
        .expect("the key")
        .split("</array>")
        .next()
        .unwrap_or_default()
}

// iOS refuses a task whose name is not in this list.
#[test]
fn the_task_id_is_in_the_plist() {
    let id = format!("<string>{}</string>", IosTaskId::RETRY);

    assert!(plist_list("BGTaskSchedulerPermittedIdentifiers").contains(&id));
    assert!(plist_list("UIBackgroundModes").contains("<string>processing</string>"));
}

// iOS stops an app that registers a task after its launch.
#[test]
fn the_retry_is_registered_before_the_app() {
    let register = START.find("RetryTask::register()").expect("a registration");
    let app = START.find("FoliumApp::new()").expect("the app");

    assert!(register < app);
}

// iOS tells the delegate of a tap that started Folium right after the launch.
#[test]
fn the_tap_delegate_is_set_before_the_app() {
    let install = START.find("TapDelegate::install()").expect("a delegate");
    let app = START.find("FoliumApp::new()").expect("the app");

    assert!(install < app);
}

#[test]
fn a_stop_reaches_only_its_own_job() {
    let runs = JobRuns::new();
    let first = runs.begin("first");
    let second = runs.begin("second");

    runs.stop("first");

    assert!(first.is_stopped());
    assert!(!second.is_stopped());
}

#[test]
fn a_stop_that_comes_before_the_run_still_holds() {
    let runs = JobRuns::new();

    runs.stop("job");

    assert!(runs.begin("job").is_stopped());
}

#[test]
fn an_ended_job_leaves_no_stop_behind() {
    let runs = JobRuns::new();
    runs.begin("job");
    runs.stop("job");

    runs.end("job");

    assert!(!runs.begin("job").is_stopped());
}

// The waiting link is one for the whole program. Each test runs in a process of its own.
mod link_request {
    use super::{AppEvent, EventBus, LinkRequest};

    const WATER: &str = "folium://notebook/Garden/f/Water%20plan.md";
    const BEDS: &str = "folium://notebook/Garden/f/Beds/Tomatoes.md";

    #[test]
    fn a_link_is_taken_one_time() {
        LinkRequest::put(WATER.to_string());

        assert_eq!(LinkRequest::take().as_deref(), Some(WATER));
        assert_eq!(LinkRequest::take(), None);
    }

    #[test]
    fn of_two_links_the_last_one_counts() {
        LinkRequest::put(WATER.to_string());
        LinkRequest::put(BEDS.to_string());

        assert_eq!(LinkRequest::take().as_deref(), Some(BEDS));
        assert_eq!(LinkRequest::take(), None);
    }

    #[test]
    fn a_link_that_comes_while_the_page_listens_tells_it() {
        let events = EventBus::new();
        let mut heard = events.subscribe();
        LinkRequest::listen(events);

        LinkRequest::put(WATER.to_string());

        assert_eq!(heard.try_recv().ok(), Some(AppEvent::OpenLink));
    }

    // The page says that it cannot read it.
    #[test]
    fn a_text_that_is_no_link_is_kept_too() {
        LinkRequest::put("folium://elsewhere".to_string());

        assert_eq!(LinkRequest::take().as_deref(), Some("folium://elsewhere"));
    }

    #[test]
    fn a_text_over_8_kb_is_dropped() {
        let events = EventBus::new();
        let mut heard = events.subscribe();
        LinkRequest::listen(events);
        let full = "a".repeat(8 * 1024);
        LinkRequest::put(full.clone());
        let _ = heard.try_recv();

        LinkRequest::put("a".repeat(8 * 1024 + 1));

        assert!(heard.try_recv().is_err());
        assert_eq!(LinkRequest::take(), Some(full));
    }
}
