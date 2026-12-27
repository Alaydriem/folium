use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct TrashItem {
    pub id: String,
    pub path: String,
    #[ts(type = "number")]
    pub deleted_ms: u64,
    #[ts(type = "number")]
    pub size: u64,
}
