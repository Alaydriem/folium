use serde::{Deserialize, Serialize};
use ts_rs::TS;

// What a person can do about it differs for each.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum TroubleKind {
    Token,
    Author,
    Deletions,
    Paused,
    Failed,
    // An unknown fault came back too often.
    Tries,
    // The oldest change waits too long.
    Old,
}
