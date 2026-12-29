use serde::{Deserialize, Serialize};

use super::{BackupRepo, BackupSettings};

// What the backup of a phone takes, and all that it takes.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct BackupFile {
    pub version: u32,
    pub repos: Vec<BackupRepo>,
    pub settings: BackupSettings,
}

impl BackupFile {
    pub const VERSION: u32 = 1;
}
