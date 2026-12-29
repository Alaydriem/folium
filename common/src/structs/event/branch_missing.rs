use serde::{Deserialize, Serialize};
use ts_rs::TS;

// The server no longer has the branch that a waiting repo was on, so another one was downloaded.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct BranchMissing {
    pub repo_id: String,
    pub wanted: String,
    // None when the repo has no branch checked out.
    pub used: Option<String>,
}
