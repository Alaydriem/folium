use super::run_outcome::RunOutcome;

// What a sync does after it tried to merge.
pub(crate) enum MergeStep {
    Done,
    // Files changed since the scan: commit them and merge again.
    Again,
    Stop(RunOutcome),
}
