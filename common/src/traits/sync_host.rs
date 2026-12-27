use crate::structs::Notice;
use crate::structs::sync::backend::StopFlag;

// What sync needs from the system around the app. Each call returns at once.
// The caller can hold a lock and can be on the main thread, so a call never waits for that thread
// and never calls back into sync.
pub trait SyncHost {
    // Asks the system to run a sync later, also when the app is gone by then.
    fn queue_retry(&self);

    // Asks for time to end a sync after the app left the screen. The system sets `stop` when it
    // takes that time away.
    fn begin_time(&self, stop: StopFlag);

    fn end_time(&self);

    // A repo has at most one notice. A new one takes its place.
    fn show(&self, notice: &Notice);

    // Shows the notice at that time, with no help from the app.
    fn plan(&self, notice: &Notice, at_ms: u64);

    fn unplan(&self, repo_id: &str);

    // Takes away the notice that is on the screen.
    fn clear(&self, repo_id: &str);

    // Asks the person to allow notices.
    fn ask(&self);
}
