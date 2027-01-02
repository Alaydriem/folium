use std::fs;
use std::path::PathBuf;

use chrono::NaiveDate;
use parking_lot::Mutex;
use tauri_plugin_curia::curia;

use crate::services::files::AtomicFile;

// The last day on which the use of the app was counted, kept over a restart.
pub struct UsedDays {
    file: PathBuf,
    last: Mutex<Option<NaiveDate>>,
}

impl UsedDays {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            file: data_dir.join("reports").join("used_day.json"),
            last: Mutex::new(None),
        }
    }

    // Calls `count` for a day after the last one, so that a clock that moved back counts nothing.
    // The day is used up only when `count` says that it kept something.
    pub fn once(&self, day: NaiveDate, count: impl FnOnce() -> bool) {
        let mut last = self.last.lock();
        // A day further ahead than one was saved while the clock was wrong. To heed it would count
        // nothing until that day.
        if last
            .or_else(|| self.saved())
            .is_some_and(|last| day <= last && day.succ_opt().is_some_and(|next| last <= next))
        {
            return;
        }
        if !count() {
            return;
        }
        // Held here too, so that a file that cannot be written does not count each time.
        *last = Some(day);
        if self.save(day).is_err() {
            curia::warn!("the day of use could not be saved");
        }
    }

    fn saved(&self) -> Option<NaiveDate> {
        serde_json::from_slice(&fs::read(&self.file).ok()?).ok()
    }

    fn save(&self, day: NaiveDate) -> Result<(), anyhow::Error> {
        if let Some(folder) = self.file.parent() {
            fs::create_dir_all(folder)?;
        }
        AtomicFile::write(&self.file, &serde_json::to_vec(&day)?)
    }
}
