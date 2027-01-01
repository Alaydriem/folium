use crate::errors::SyncError;

// How a clone ended: it worked, or the kind of its failure.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloneOutcome {
    Worked,
    Cancelled,
    Refused,
    NoAnswer,
    NoRepository,
    Certificate,
    Disk,
    Other,
}

impl CloneOutcome {
    // From the type of the error only, never from its words. None for a failure of no such type.
    pub fn of(error: Option<&SyncError>) -> Self {
        match error {
            Some(SyncError::Stopped) => Self::Cancelled,
            Some(SyncError::Auth | SyncError::Forbidden) => Self::Refused,
            Some(SyncError::Network(_)) => Self::NoAnswer,
            Some(SyncError::NoRepoThere) => Self::NoRepository,
            Some(SyncError::Certificate(_)) => Self::Certificate,
            Some(SyncError::Io(_)) => Self::Disk,
            _ => Self::Other,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Worked => "worked",
            Self::Cancelled => "cancelled",
            Self::Refused => "refused",
            Self::NoAnswer => "no_answer",
            Self::NoRepository => "no_repository",
            Self::Certificate => "certificate",
            Self::Disk => "disk",
            Self::Other => "other",
        }
    }
}
