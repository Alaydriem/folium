use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct NoteDates {
    // None with no commit, and also when the oldest commits are not in this clone.
    #[ts(type = "number | null")]
    pub created_ms: Option<u64>,
    // Whether a commit holds the note under its present path.
    pub committed: bool,
    #[ts(type = "number")]
    pub updated_ms: u64,
}
