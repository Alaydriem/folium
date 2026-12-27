use crate::structs::ClonePhase;

// One report of a clone that runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CloneStep {
    pub phase: ClonePhase,
    pub done: u32,
    pub total: u32,
    pub bytes: u64,
}
