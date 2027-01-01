use common::structs::JoinOutcome;

// Why the sync server did not do what was asked. No text holds an address, a code or a key.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RelayError {
    // The key is not known any more.
    Removed,
    // There is no key for the address that is set.
    NoKey,
    // The key store of the system did not give the key.
    KeyUnread,
    // The code is wrong, used or too old.
    BadCode,
    // The person has the most devices already.
    Full,
    TooMany,
    Forbidden,
    Status(u16),
    NoAnswer,
    BadAnswer,
}

impl RelayError {
    // The kind of failure that a usage report tells for a join.
    pub(crate) fn outcome(&self) -> JoinOutcome {
        match self {
            Self::BadCode => JoinOutcome::BadCode,
            Self::Full => JoinOutcome::Full,
            Self::TooMany => JoinOutcome::TooMany,
            Self::NoAnswer => JoinOutcome::NoAnswer,
            Self::Status(_) | Self::BadAnswer | Self::Forbidden => JoinOutcome::Server,
            Self::Removed | Self::NoKey | Self::KeyUnread => JoinOutcome::Other,
        }
    }
}

impl std::fmt::Display for RelayError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let text = match self {
            Self::Removed => "This device was removed from the server. Join again with a new code.",
            Self::NoKey => "Join again with a new code.",
            Self::KeyUnread => "The key of the sync server could not be read on this device.",
            Self::BadCode => "This code does not work. It may be used already, or too old.",
            Self::Full => "You have the most devices already.",
            Self::TooMany => "The server asks to wait. Try again later.",
            Self::Forbidden => "The server did not allow that.",
            Self::Status(502..=504) => "The server is starting again or cannot be reached.",
            Self::Status(code) => return write!(f, "The server answered with error {code}."),
            Self::NoAnswer => "The server did not answer.",
            Self::BadAnswer => "The server gave an answer that Folium does not understand.",
        };
        f.write_str(text)
    }
}

impl std::error::Error for RelayError {}
