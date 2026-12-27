use common::structs::TrashItem;
use serde::{Deserialize, Serialize};

// What the file beside a deleted entry holds. The age counts the time that the app saw, so a
// clock that is wrong for a moment does not empty the trash.
#[derive(Debug, Serialize, Deserialize)]
pub struct TrashRecord {
    #[serde(flatten)]
    pub item: TrashItem,
    #[serde(default)]
    pub age_ms: u64,
    #[serde(default)]
    pub seen_ms: u64,
}
