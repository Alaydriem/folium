use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use sentry::Envelope;
use sentry::protocol::Level;
use uuid::Uuid;

use super::{BoxKind, WaitingReport};
use crate::services::files::AtomicFile;

// The reports that wait to be sent, one file each. The name of a file starts with its time, so
// that the names are in the order of age.
#[derive(Clone)]
pub struct ReportBox {
    folder: PathBuf,
}

impl ReportBox {
    const MOST: usize = 20;

    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            folder: data_dir.join("reports").join("waiting"),
        }
    }

    // Takes no lock, so that a panic hook can call it.
    pub fn put(&self, kind: BoxKind, bytes: &[u8]) -> Result<(), anyhow::Error> {
        fs::create_dir_all(&self.folder)?;
        let time = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|since| since.as_nanos())
            .unwrap_or_default();
        let name = format!(
            "{time:030}-{}.{}",
            Uuid::new_v4().simple(),
            kind.extension()
        );
        let written = self.folder.join(name);
        AtomicFile::write(&written, bytes)?;

        // Never the new one: after the clock was set back, its name is that of the oldest.
        let mut older = self.waiting();
        older.retain(|report| report.file() != written);
        for oldest in older
            .iter()
            .take((older.len() + 1).saturating_sub(Self::MOST))
        {
            self.done(oldest);
        }
        Ok(())
    }

    // The oldest first.
    pub fn waiting(&self) -> Vec<WaitingReport> {
        let Ok(entries) = fs::read_dir(&self.folder) else {
            return Vec::new();
        };
        let mut waiting: Vec<WaitingReport> = entries
            .flatten()
            .filter_map(|entry| {
                let file = entry.path();
                let kind = BoxKind::of(file.extension()?.to_str()?)?;
                Some(WaitingReport::new(kind, file))
            })
            .collect();
        waiting.sort_by(|one, other| one.file().cmp(other.file()));
        waiting
    }

    // Whether the report of a crash waits, and not only reports of errors that Folium logged.
    pub fn holds_fatal(&self) -> bool {
        self.waiting()
            .iter()
            .filter(|report| report.kind() == BoxKind::Crash)
            .filter_map(|report| Envelope::from_slice(&report.bytes().ok()?).ok())
            .any(|envelope| {
                envelope
                    .event()
                    .is_some_and(|event| event.level == Level::Fatal)
            })
    }

    // A file that cannot be removed now stays, and is the oldest the next time too.
    pub fn done(&self, report: &WaitingReport) {
        let _ = fs::remove_file(report.file());
    }

    pub fn clear(&self, kind: BoxKind) {
        for report in self.waiting().iter().filter(|report| report.kind() == kind) {
            self.done(report);
        }
        self.sweep();
    }

    // A write that the system cut off leaves a file that holds a report, of either kind.
    fn sweep(&self) {
        let Ok(entries) = fs::read_dir(&self.folder) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            if name.to_string_lossy().starts_with(AtomicFile::TEMP_PREFIX) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}
