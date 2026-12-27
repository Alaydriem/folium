// What the system is told after a run with no window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunAnswer {
    // All is sent, or only the person can help.
    Done,
    // Work still waits, and another try makes sense.
    Again,
}
