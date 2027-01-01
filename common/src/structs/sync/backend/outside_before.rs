use serde::{Deserialize, Serialize};

use crate::structs::RepoPath;

// Where git holds the text of a file from before another program changed it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OutsideBefore {
    // The commit before the first one that named the file.
    pub commit: String,
    // The name of the file there.
    pub path: RepoPath,
}
