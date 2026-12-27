use std::collections::HashMap;
use std::sync::Arc;

use parking_lot::Mutex;

// One write lock for each repo.
#[derive(Debug, Default)]
pub struct RepoLocks {
    locks: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
}

impl RepoLocks {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn get(&self, repo_id: &str) -> Arc<tokio::sync::Mutex<()>> {
        self.locks
            .lock()
            .entry(repo_id.to_string())
            .or_default()
            .clone()
    }
}
