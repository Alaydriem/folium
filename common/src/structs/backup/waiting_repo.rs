use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::RepoColor;

// A repo of the backup that is not downloaded on this phone yet.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct WaitingRepo {
    pub id: String,
    pub name: String,
    pub address: String,
    pub color: RepoColor,
    #[serde(default)]
    pub dye: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
}
