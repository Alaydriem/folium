use super::{CloneOutcome, JoinOutcome};

// One thing that a usage report tells. It has no field that could hold a name or an address.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UsageEvent {
    AppUsed,
    NotebookCloned {
        // Of the download and the writing of the files.
        seconds: u64,
        // The bytes of the git data. Only their size group leaves the device.
        size: u64,
        outcome: CloneOutcome,
    },
    SyncServerJoined {
        outcome: JoinOutcome,
    },
}
