use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

// What the file of one artifact holds. The file name is a hash, so the record says whose it is.
#[derive(Serialize, Deserialize)]
pub(super) struct StorageRecord {
    pub(super) repo: String,
    pub(super) path: String,
    pub(super) data: BTreeMap<String, String>,
    // The time that the app saw the page missing, so a clock that is wrong for a moment removes
    // nothing.
    #[serde(default)]
    pub(super) missing_age_ms: u64,
    // When the app last saw it missing. None while the page is there.
    #[serde(default)]
    pub(super) missing_seen_ms: Option<u64>,
}
