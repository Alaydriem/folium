use sentry::protocol::Event;
use sentry::{Envelope, Transport};
use serde_json::{Value, json};

use super::{BoxKind, ReportBox};

// Where a Sentry report goes: into the box, as the bytes that the service will get.
pub struct BoxTransport {
    waiting: ReportBox,
}

impl BoxTransport {
    pub fn new(waiting: ReportBox) -> Self {
        Self { waiting }
    }

    // The envelope is written here because the event of the SDK has no place for the setting
    // that stops the service from taking the address of the sender as the address of the user.
    fn envelope(event: &Event<'static>) -> Result<Vec<u8>, serde_json::Error> {
        let mut payload = serde_json::to_value(event)?;
        payload["sdk"] = json!({
            "name": "folium",
            "version": env!("CARGO_PKG_VERSION"),
            "settings": { "infer_ip": "never" },
        });
        let payload = payload.to_string();
        let header: Value = json!({ "event_id": event.event_id.simple().to_string() });
        let item: Value = json!({ "type": "event", "length": payload.len() });
        Ok(format!("{header}\n{item}\n{payload}\n").into_bytes())
    }
}

impl Transport for BoxTransport {
    // A report that cannot be written is lost. To log that here could start a report again.
    fn send_envelope(&self, envelope: Envelope) {
        if let Some(Ok(bytes)) = envelope.event().map(Self::envelope) {
            let _ = self.waiting.put(BoxKind::Crash, &bytes);
        }
    }
}
