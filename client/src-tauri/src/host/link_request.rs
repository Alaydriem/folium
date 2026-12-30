use common::structs::AppEvent;
use parking_lot::Mutex;

use crate::events::EventBus;

static WAITING: Mutex<Option<String>> = Mutex::new(None);
static EVENTS: Mutex<Option<EventBus>> = Mutex::new(None);

// Another app handed Folium a link. The link can start Folium, so it waits here until the page
// takes it. It is not read here: the page also says when a link cannot be read.
pub struct LinkRequest;

impl LinkRequest {
    // Any web page can send a link, so one of any length is not held.
    const LONGEST: usize = 8 * 1024;

    // From here on the page hears of a link at once.
    pub fn listen(events: EventBus) {
        *EVENTS.lock() = Some(events);
    }

    pub fn put(link: String) {
        if link.len() > Self::LONGEST {
            return;
        }
        *WAITING.lock() = Some(link);
        if let Some(events) = &*EVENTS.lock() {
            events.publish(AppEvent::OpenLink);
        }
    }

    pub fn take() -> Option<String> {
        WAITING.lock().take()
    }
}
