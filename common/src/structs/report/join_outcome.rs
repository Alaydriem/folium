// How joining a sync server ended: it worked, or the kind of its failure.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JoinOutcome {
    Worked,
    BadAddress,
    BadCode,
    Full,
    TooMany,
    NoAnswer,
    Server,
    Other,
}

impl JoinOutcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Worked => "worked",
            Self::BadAddress => "bad_address",
            Self::BadCode => "bad_code",
            Self::Full => "full",
            Self::TooMany => "too_many",
            Self::NoAnswer => "no_answer",
            Self::Server => "server",
            Self::Other => "other",
        }
    }
}
