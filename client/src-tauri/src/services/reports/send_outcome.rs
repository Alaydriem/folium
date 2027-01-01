// What became of one report that was to be sent.
pub(crate) enum SendOutcome {
    Sent,
    // The service will not take it, now or later.
    Refused,
    // Why it did not arrive. It stays, and its service is not asked again in this round.
    Later(&'static str),
}
