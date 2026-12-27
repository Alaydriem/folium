use std::collections::BTreeSet;

use common::structs::Conflict;
use serde::{Deserialize, Serialize};

use super::open_question::OpenQuestion;

// What the sync of one repo must still know after a restart.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub(crate) struct SyncRecord {
    pub question: Option<OpenQuestion>,
    // Deletions that the person said to send, and ones said to take in.
    pub approved_out: BTreeSet<String>,
    pub approved_in: BTreeSet<String>,
    // Files that the person said to keep, until they are back and sent.
    pub keep: BTreeSet<String>,
    pub conflicts: Vec<Conflict>,
    pub author_missing: bool,
    pub last_ok_ms: Option<u64>,
}

impl SyncRecord {
    pub fn needs_you(&self) -> bool {
        self.question.is_some() || !self.conflicts.is_empty() || self.author_missing
    }

    pub fn succeeded(&mut self, now_ms: u64) {
        self.question = None;
        self.approved_out.clear();
        self.approved_in.clear();
        self.keep.clear();
        self.author_missing = false;
        self.last_ok_ms = Some(now_ms);
    }
}
