use common::structs::sync::backend::ScanResult;

// What a scan saw: the public result, and the index entries that have neither a file nor a
// commit behind them.
#[derive(Default)]
pub(crate) struct ScanSnapshot {
    pub result: ScanResult,
    pub ghosts: Vec<String>,
    // Committed files that stay on disk but leave the commit.
    pub untracked: Vec<String>,
}
