use super::retry_rule::RetryRule;

// How one sync ended. An open question is in the record, not here.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum RunOutcome {
    Done,
    Offline,
    // Another program is in the way, so another try comes soon.
    Busy(String),
    Paused(String),
    Failed {
        message: String,
        needs_token: bool,
        retry: RetryRule,
    },
    // The app is closing, or the system took the time away.
    Stopped,
}

impl RunOutcome {
    // For a sync that sent nothing. One that is done then waits for an answer.
    pub fn retry(&self) -> RetryRule {
        match self {
            Self::Offline | Self::Busy(_) | Self::Stopped => RetryRule::Later,
            Self::Failed { retry, .. } => *retry,
            Self::Done | Self::Paused(_) => RetryRule::Person,
        }
    }
}
