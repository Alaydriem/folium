use std::fs::Metadata;
use std::time::{SystemTime, UNIX_EPOCH};

// What an entry looked like on disk, to see whether it changed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stamp {
    folder: bool,
    size: u64,
    modified: Option<SystemTime>,
}

impl Stamp {
    pub fn of(metadata: &Metadata) -> Self {
        let folder = metadata.is_dir();
        Self {
            folder,
            // A folder changes its time when a file in it changes, which is not a change of it.
            size: if folder { 0 } else { metadata.len() },
            modified: if folder {
                None
            } else {
                metadata.modified().ok()
            },
        }
    }

    // None for a folder, and where the system tells no time.
    pub fn file(&self) -> Option<(u64, SystemTime)> {
        self.modified
            .filter(|_| !self.folder)
            .map(|modified| (self.size, modified))
    }

    pub fn millis(metadata: &Metadata) -> u64 {
        metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |since| since.as_millis() as u64)
    }
}
