use common::structs::AppEvent;
use parking_lot::Mutex;

use crate::events::EventBus;
use crate::services::repos::RepoService;

static WAITING: Mutex<Option<String>> = Mutex::new(None);
static EVENTS: Mutex<Option<EventBus>> = Mutex::new(None);

// The person tapped a notice, and wants the Sync screen of its repo. The tap can start Folium,
// so the request waits here until the page takes it.
pub struct OpenRequest;

impl OpenRequest {
    // From here on the page hears of a tap at once.
    pub fn listen(events: EventBus) {
        *EVENTS.lock() = Some(events);
    }

    pub fn put(repo_id: String) {
        *WAITING.lock() = Some(repo_id);
        if let Some(events) = &*EVENTS.lock() {
            events.publish(AppEvent::OpenSync);
        }
    }

    // One time for each tap. Another app can send any id, so only a repo of the list counts.
    pub async fn take(repos: &RepoService) -> Result<Option<String>, anyhow::Error> {
        let Some(wanted) = WAITING.lock().take() else {
            return Ok(None);
        };
        let known = repos.list().await?.iter().any(|repo| repo.id == wanted);
        Ok(known.then_some(wanted))
    }
}
