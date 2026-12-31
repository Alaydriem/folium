use std::path::PathBuf;

use common::structs::AppEvent;
use parking_lot::Mutex;

use crate::events::EventBus;

static WAITING: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
static EVENTS: Mutex<Option<EventBus>> = Mutex::new(None);

// The files that the system handed over wait here until the page takes them. All of them are
// kept, because Windows starts the program once for each file.
pub struct FileRequest;

impl FileRequest {
    // From here on the page hears of a file at once.
    pub fn listen(events: EventBus) {
        *EVENTS.lock() = Some(events);
    }

    // A file that waits already is not added a second time.
    pub fn put(files: Vec<PathBuf>) {
        if files.is_empty() {
            return;
        }
        {
            let mut waiting = WAITING.lock();
            for file in files {
                if !waiting.contains(&file) {
                    waiting.push(file);
                }
            }
        }
        if let Some(events) = &*EVENTS.lock() {
            events.publish(AppEvent::OpenFile);
        }
    }

    pub fn waits() -> bool {
        !WAITING.lock().is_empty()
    }

    pub fn take() -> Vec<PathBuf> {
        std::mem::take(&mut *WAITING.lock())
    }
}
