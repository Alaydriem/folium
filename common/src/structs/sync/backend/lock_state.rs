use super::BusyState;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LockState {
    // None for a detached HEAD.
    pub branch: Option<String>,
    pub busy: Option<BusyState>,
    // No commit yet.
    pub unborn: bool,
    pub has_remote: bool,
    pub has_upstream: bool,
}
