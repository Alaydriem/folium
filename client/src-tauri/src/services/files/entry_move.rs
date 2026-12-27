use common::structs::RepoPath;
use serde::{Deserialize, Serialize};

// One file or folder that goes to another path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EntryMove {
    pub from: RepoPath,
    pub to: RepoPath,
}
