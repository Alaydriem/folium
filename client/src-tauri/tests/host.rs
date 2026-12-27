use folium_lib::host::{IosTaskId, JobRuns};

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
