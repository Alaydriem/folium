use std::time::Instant;

use common::structs::sync::backend::CloneStep;

// What a clone meter sent last, and what still waits.
#[derive(Default)]
pub(crate) struct MeterState {
    // The last step that was seen, sent or not.
    pub latest: Option<CloneStep>,
    // The most bytes that a step told. The steps that write the files tell none.
    pub bytes: u64,
    pub sent_at: Option<Instant>,
    pub waiting: bool,
}
