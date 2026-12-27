use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::ChangeSource;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct RepoChanged {
    pub repo_id: String,
    pub paths: Vec<String>,
    pub source: ChangeSource,
}
