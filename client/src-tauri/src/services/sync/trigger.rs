use std::time::Duration;

// What wakes the schedule of a repo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trigger {
    // A file changed, so a sync is due once the changes stop.
    Changed,
    // Sync at once: the person asked, or came back to the app.
    Now,
    // The quiet time of the repo settings changed.
    Idle(Duration),
}
