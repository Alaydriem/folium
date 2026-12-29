use std::time::Duration;

// What wakes the schedule of a repo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trigger {
    // The person typed in a note, so a sync is due once they stop for the pause of the notebook.
    Typed,
    // A file changed in another way, so a sync is due once these changes stop.
    Changed,
    // The person left a note, so what waits is due at once.
    Left,
    // Sync at once: the person asked, or all sync is on again.
    Now,
    // The person came back to the app.
    Back,
    // The quiet time of the repo settings changed.
    Idle(Duration),
    // The light looks go slow, or back to their usual times.
    Slow(bool),
    // The sync server said that there is something new: look now.
    Ring,
    // The window was shown or hidden, so the time of the next look is another.
    Surface,
}
