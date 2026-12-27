use serde::{Deserialize, Serialize};
use ts_rs::TS;

// The parts of a clone, in the order in which they come.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum ClonePhase {
    Connecting,
    Receiving,
    Unpacking,
    Writing,
}
