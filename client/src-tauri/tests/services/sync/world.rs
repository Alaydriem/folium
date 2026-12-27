use std::path::PathBuf;
use std::time::{Duration, Instant};

use super::engine_app::EngineApp;
use super::git::device::Device;
use super::git::sandbox::Sandbox;

// Two devices of one remote: the PC runs the app, the phone plays the other device.
pub struct World<'a> {
    pub pc: Device<'a>,
    pub phone: Device<'a>,
    pub data: PathBuf,
}

impl<'a> World<'a> {
    pub fn new(sandbox: &'a Sandbox, files: &[(&str, &[u8])]) -> Self {
        sandbox.seed(files);
        Self {
            pc: sandbox.device("PC"),
            phone: sandbox.device("Phone"),
            data: sandbox.path().join("app"),
        }
    }

    pub fn app(&self) -> EngineApp {
        EngineApp::new(&self.data, &self.pc.root, |_| {})
    }

    pub fn remote_tip(&self) -> String {
        self.pc
            .git(&["ls-remote", "origin", "refs/heads/main"])
            .trim()
            .to_string()
    }

    pub fn head(&self) -> String {
        self.pc.git(&["rev-parse", "HEAD"]).trim().to_string()
    }

    // Waits until the remote holds the file.
    pub async fn wait_for(&mut self, path: &str) {
        let started = Instant::now();
        loop {
            let remote = self.phone.git(&["ls-remote", "origin", "refs/heads/main"]);
            let tip = remote.split_whitespace().next().unwrap_or_default();
            self.phone.git(&["fetch", "-q"]);
            let held = self.phone.git(&["ls-tree", "-r", "--name-only", tip]);
            if held.lines().any(|line| line == path) {
                return;
            }
            assert!(
                started.elapsed() < Duration::from_secs(15),
                "{path} never arrived"
            );
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }
}
