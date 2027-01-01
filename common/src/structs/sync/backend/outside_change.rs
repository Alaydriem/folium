use serde::{Deserialize, Serialize};

use super::OutsideBefore;
use crate::structs::RepoPath;

// A file that another device says another program changed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OutsideChange {
    pub path: RepoPath,
    // The time of the newest commit that named it.
    pub at_ms: u64,
    // None when the text that this device keeps must stay: it has commits of its own, or the
    // file is new.
    #[serde(default)]
    pub before: Option<OutsideBefore>,
    // The text at `before`, as a checkout here writes it. The text of a note is never saved with
    // the change.
    #[serde(skip)]
    pub before_text: Option<Vec<u8>>,
}
