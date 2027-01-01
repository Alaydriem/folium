use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use chrono::NaiveDate;
use parking_lot::Mutex;

use crate::services::files::AtomicFile;

// The places in the code that were reported today, kept over a restart. A fault that repeats
// then makes one report a day.
pub struct ReportedPlaces {
    file: PathBuf,
    today: Mutex<(Option<NaiveDate>, BTreeSet<String>)>,
}

impl ReportedPlaces {
    // A day with more places than this has one fault that shows in many, and they add nothing.
    const MOST: usize = 100;

    pub fn new(data_dir: PathBuf) -> Self {
        let file = data_dir.join("reports").join("places.json");
        let saved = fs::read(&file)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<(NaiveDate, BTreeSet<String>)>(&bytes).ok());
        let today = match saved {
            Some((day, places)) => (Some(day), places),
            None => (None, BTreeSet::new()),
        };
        Self {
            file,
            today: Mutex::new(today),
        }
    }

    // True when this place was not reported on this day. It counts as reported from now.
    pub fn first_on(&self, place: &str, day: NaiveDate) -> bool {
        let mut today = self.today.lock();
        if today.0 != Some(day) {
            *today = (Some(day), BTreeSet::new());
        }
        if today.1.len() >= Self::MOST || !today.1.insert(place.to_string()) {
            return false;
        }
        // Without the file, the place can be reported again after a restart.
        if let Some(folder) = self.file.parent()
            && fs::create_dir_all(folder).is_ok()
            && let Ok(bytes) = serde_json::to_vec(&(day, &today.1))
        {
            let _ = AtomicFile::write(&self.file, &bytes);
        }
        true
    }
}
