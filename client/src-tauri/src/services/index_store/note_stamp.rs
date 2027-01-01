use std::fs;
use std::io;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::services::files::Stamp;

// What the file of a note looked like just before it was read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NoteStamp {
    pub size: u64,
    // Nanoseconds since 1970.
    pub modified: i64,
    // False when the file changed so short before that a second change can have the same time.
    pub settled: bool,
}

impl NoteStamp {
    // The coarsest clock of a file system that a repo can be on.
    const RESOLUTION: Duration = Duration::from_secs(2);

    pub fn new(size: u64, modified: i64, settled: bool) -> Self {
        Self {
            size,
            modified,
            settled,
        }
    }

    // A link gives the file that it goes to.
    pub fn of(file: &Path) -> io::Result<Self> {
        let metadata = fs::metadata(file)?;
        let modified = metadata.modified()?;
        let now = SystemTime::now();
        let apart = now
            .duration_since(modified)
            .unwrap_or_else(|ahead| ahead.duration());
        Ok(Self::new(
            metadata.len(),
            Self::nanos(modified),
            apart > Self::RESOLUTION,
        ))
    }

    // Size and time of a file as `of` gives them, from what a snapshot saw.
    pub fn kept(seen: &Stamp) -> Option<(u64, i64)> {
        seen.file()
            .map(|(size, modified)| (size, Self::nanos(modified)))
    }

    fn nanos(modified: SystemTime) -> i64 {
        match modified.duration_since(UNIX_EPOCH) {
            Ok(since) => i64::try_from(since.as_nanos()).unwrap_or(i64::MAX),
            Err(before) => i64::try_from(before.duration().as_nanos()).map_or(i64::MIN, |n| -n),
        }
    }

    // Whether the file is surely the one that was read, seen from the stamp of that time.
    pub fn holds(&self, now: &Self) -> bool {
        self.settled && self.size == now.size && self.modified == now.modified
    }
}
