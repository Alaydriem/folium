use chrono::{SecondsFormat, Utc};
use common::structs::UsageEvent;
use serde_json::{Value, json};
use uuid::Uuid;

use super::{CloneSize, DeviceFacts};

// The usage event that leaves the device, as PostHog takes it. It is made from the fields that are
// allowed. The model of the device is not one of them.
pub struct UsageReport;

impl UsageReport {
    pub fn of(event: &UsageEvent, facts: &DeviceFacts, id: &str) -> Vec<u8> {
        let mut properties = json!({
            "app_version": facts.version,
            "system": facts.system,
            "system_version": facts.system_version,
            "form": facts.form,
        });
        let name = match event {
            UsageEvent::AppUsed => "AppUsed",
            UsageEvent::NotebookCloned {
                seconds,
                size,
                outcome,
            } => {
                properties["seconds"] = Value::from(*seconds);
                properties["size"] = Value::from(CloneSize::group(*size));
                properties["outcome"] = Value::from(outcome.as_str());
                "NotebookCloned"
            }
            UsageEvent::SyncServerJoined { outcome } => {
                properties["outcome"] = Value::from(outcome.as_str());
                "SyncServerJoined"
            }
        };
        json!({
            "event": name,
            "distinct_id": id,
            // So that an event that is sent twice counts once.
            "uuid": Uuid::new_v4().to_string(),
            "timestamp": Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true),
            "properties": properties,
        })
        .to_string()
        .into_bytes()
    }
}
