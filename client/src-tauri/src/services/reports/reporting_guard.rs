use std::cell::Cell;

thread_local! {
    static REPORTING: Cell<bool> = const { Cell::new(false) };
}

// Held while a thread makes a report, so that a fault in that work starts no second report.
pub(crate) struct ReportingGuard;

impl ReportingGuard {
    // None on a thread that makes a report already.
    pub(crate) fn enter() -> Option<Self> {
        let busy = REPORTING.try_with(|reporting| reporting.replace(true));
        matches!(busy, Ok(false)).then_some(Self)
    }
}

impl Drop for ReportingGuard {
    fn drop(&mut self) {
        let _ = REPORTING.try_with(|reporting| reporting.set(false));
    }
}
