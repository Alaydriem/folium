use serde::{Deserialize, Serialize};
use ts_rs::TS;

// How far the setup of sync is, in the order in which it goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum SetupPhase {
    // The server is asked what is there.
    Reaching,
    // It took the address and the token.
    Accepted,
    Sending,
}
