use common::structs::sync::backend::StopFlag;
use tokio::time::Instant;

#[derive(Default)]
pub(crate) struct LeaveState {
    // The time of the system that is in use now.
    pub time: Option<StopFlag>,
    pub saves: u64,
    pub leaves: u64,
    // The leave for which the time was asked.
    pub asked_for: u64,
    pub last_save: Option<Instant>,
}
