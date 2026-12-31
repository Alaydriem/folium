use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct ArtifactAccess {
    pub url: String,
    // Whether pages may load external content now.
    pub external: bool,
    // The window must be made again to follow that setting: its network block is as before.
    pub restart: bool,
    // The page loads only after the person asks for it.
    pub ask: bool,
}
