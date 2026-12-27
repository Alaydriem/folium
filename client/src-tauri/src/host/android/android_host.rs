use common::structs::Notice;
use common::structs::sync::backend::StopFlag;
use common::traits::SyncHost;
use tauri_plugin_curia::curia;

use super::AndroidBridge;

// Android gives no time to ask for: a job of the system does the rest.
pub struct AndroidHost;

impl AndroidHost {
    pub(crate) fn new() -> Self {
        Self
    }

    fn call(name: &'static str, texts: &[&str], at_ms: Option<u64>) {
        if let Err(e) = AndroidBridge::call(name, texts, at_ms) {
            curia::error!("Android did not take a request", {
                "step": name.to_string(),
                "error": e.to_string(),
            });
        }
    }
}

impl SyncHost for AndroidHost {
    fn queue_retry(&self) {
        Self::call("queue", &[], None);
    }

    fn begin_time(&self, _stop: StopFlag) {}

    fn end_time(&self) {}

    fn show(&self, notice: &Notice) {
        Self::call("show", &[&notice.repo_id, &notice.text], None);
    }

    fn plan(&self, notice: &Notice, at_ms: u64) {
        Self::call("plan", &[&notice.repo_id, &notice.text], Some(at_ms));
    }

    fn unplan(&self, repo_id: &str) {
        Self::call("unplan", &[repo_id], None);
    }

    fn clear(&self, repo_id: &str) {
        Self::call("clear", &[repo_id], None);
    }

    fn ask(&self) {
        Self::call("ask", &[], None);
    }
}
