use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::IgnoreRule;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct HiddenGroup {
    // Empty for the repo root.
    pub folder: String,
    pub files: u32,
    #[ts(type = "number")]
    pub size: u64,
    pub rule: IgnoreRule,
}
