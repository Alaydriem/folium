// What one look at the server of a repo found.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Looked {
    // Something that this device has not, so a sync is due.
    New,
    Same,
    Failed,
    // The server asks to wait.
    HeldBack,
    // Nothing was found out.
    Skipped,
}
