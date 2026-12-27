use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::thread;
use std::time::{Duration, Instant};

use folium_lib::services::sync::SyncStep;

// Where the kill test stops the app: the step, and the file that says it is there.
pub static KILL_AT: OnceLock<(String, PathBuf)> = OnceLock::new();

pub struct Kill;

impl Kill {
    pub const STEP: &'static str = "FOLIUM_KILL_STEP";
    pub const DIR: &'static str = "FOLIUM_KILL_DIR";
    pub const STEPS: [SyncStep; 6] = [
        SyncStep::Started,
        SyncStep::Scanned,
        SyncStep::Committed,
        SyncStep::Fetched,
        SyncStep::Merged,
        SyncStep::Pushed,
    ];

    // Says where it is and then waits to be killed.
    pub fn wait_here(step: SyncStep) {
        let Some((wanted, marker)) = KILL_AT.get() else {
            return;
        };
        if format!("{step:?}") == *wanted {
            fs::write(marker, "here").unwrap();
            loop {
                thread::park();
            }
        }
    }

    pub fn child(dir: &Path, step: SyncStep) {
        let marker = dir.join("marker");
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "services::sync::engine::kill_child",
                "--exact",
                "--ignored",
                "--nocapture",
            ])
            .env(Self::STEP, format!("{step:?}"))
            .env(Self::DIR, dir)
            .stdout(Stdio::null())
            .stderr(Stdio::inherit())
            .spawn()
            .expect("child");
        let started = Instant::now();
        while !marker.exists() {
            let ended = child.try_wait().unwrap();
            assert!(
                ended.is_none(),
                "{step:?}: the child ended first: {ended:?}"
            );
            assert!(started.elapsed() < Duration::from_secs(30), "{step:?}");
            thread::sleep(Duration::from_millis(20));
        }
        child.kill().expect("kill");
        child.wait().expect("wait");
    }
}
