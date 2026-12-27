use serde::{Deserialize, Serialize};

// One path that a merge changes. The ids are git blob ids; None means no file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct CheckoutEntry {
    pub path: String,
    pub old: Option<String>,
    pub new: Option<String>,
    pub mode: u32,
    // False for an entry that only the index takes: its file is never touched.
    pub write: bool,
}
