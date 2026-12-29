// What a server holds at an address, seen from one notebook.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RemoteLook {
    // No branch at all.
    Empty,
    // The branch of this notebook points at a version that this notebook has.
    Own,
    Other,
}
