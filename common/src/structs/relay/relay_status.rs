use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::RelayState;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct RelayStatus {
    pub state: RelayState,
    // Repos over the limit of the server, which keep their regular looks.
    pub repos_left_out: u32,
}
