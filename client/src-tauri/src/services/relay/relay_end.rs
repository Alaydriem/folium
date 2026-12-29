// Why one connection to the sync server is over.
pub(crate) enum RelayEnd {
    // It is not wanted any more.
    Unwanted,
    // The repos changed, so the server gets a new list.
    Changed,
    Lost,
    Removed,
}
