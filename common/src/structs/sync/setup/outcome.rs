use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::SetupFailure;

// How the setup of sync ended.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum SetupOutcome {
    // The notebook is connected, and all of it is at the server.
    Done,
    // The notebook is connected. A later sync sends it.
    SendsLater,
    // The person canceled. The notebook is as it was.
    Stopped,
    // The notebook is as it was.
    Failed { failure: SetupFailure },
}
