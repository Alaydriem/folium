// The boundaries between the steps of one sync, where an app can be stopped.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncStep {
    Started,
    Scanned,
    Committed,
    Fetched,
    Merged,
    Pushed,
}
