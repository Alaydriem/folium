#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PushResult {
    Pushed,
    UpToDate,
    // The remote has commits that this repo does not. Fetch and merge again.
    Rejected,
    NoRemote,
}
