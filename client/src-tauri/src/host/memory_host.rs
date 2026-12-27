use common::structs::Notice;
use common::structs::sync::backend::StopFlag;
use common::traits::SyncHost;
use parking_lot::Mutex;

// Keeps each call in order. For tests.
#[derive(Default)]
pub struct MemoryHost {
    calls: Mutex<Vec<String>>,
    time: Mutex<Option<StopFlag>>,
}

impl MemoryHost {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn calls(&self) -> Vec<String> {
        self.calls.lock().clone()
    }

    // As a system that takes the time away.
    pub fn expire(&self) {
        if let Some(stop) = &*self.time.lock() {
            stop.stop();
        }
    }

    fn note(&self, call: String) {
        self.calls.lock().push(call);
    }
}

impl SyncHost for MemoryHost {
    fn queue_retry(&self) {
        self.note("queue_retry".to_string());
    }

    fn begin_time(&self, stop: StopFlag) {
        *self.time.lock() = Some(stop);
        self.note("begin_time".to_string());
    }

    fn end_time(&self) {
        *self.time.lock() = None;
        self.note("end_time".to_string());
    }

    fn show(&self, notice: &Notice) {
        self.note(format!("show {}: {}", notice.repo_id, notice.text));
    }

    fn plan(&self, notice: &Notice, at_ms: u64) {
        self.note(format!("plan {} {at_ms}: {}", notice.repo_id, notice.text));
    }

    fn unplan(&self, repo_id: &str) {
        self.note(format!("unplan {repo_id}"));
    }

    fn clear(&self, repo_id: &str) {
        self.note(format!("clear {repo_id}"));
    }

    fn ask(&self) {
        self.note("ask".to_string());
    }
}
