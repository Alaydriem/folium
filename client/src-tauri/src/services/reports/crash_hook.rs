use std::panic;
use std::sync::Arc;

use super::ReportService;

// Makes a report of every panic, on any thread, and then runs the hook that was there before.
pub struct CrashHook;

impl CrashHook {
    pub fn install(reports: Arc<ReportService>) {
        let previous = panic::take_hook();
        panic::set_hook(Box::new(move |info| {
            reports.panicked(info.location());
            previous(info);
        }));
    }
}
