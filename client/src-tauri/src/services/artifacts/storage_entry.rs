use std::collections::BTreeMap;

// The stored data of one artifact, as it is in memory.
pub(super) struct StorageEntry {
    pub(super) repo: String,
    pub(super) path: String,
    pub(super) data: BTreeMap<String, String>,
    // The bytes of all keys and values.
    pub(super) size: usize,
    // True while the file on disk is older than `data`.
    pub(super) dirty: bool,
}
