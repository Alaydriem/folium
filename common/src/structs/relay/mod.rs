use serde::{Deserialize, Serialize};
use ts_rs::TS;

mod relay_status;

pub use relay_status::RelayStatus;

// How this device stands with its sync server.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum RelayState {
    #[default]
    Off,
    Connecting,
    Connected,
    Failed {
        reason: String,
        // Only a new code helps.
        join_again: bool,
    },
}
