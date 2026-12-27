// Another program is in the middle of something in this repo. Nothing is written until it ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BusyState {
    IndexLocked,
    Merge,
    Rebase,
    CherryPick,
    Revert,
    Bisect,
    UnmergedFiles,
    Other,
}
