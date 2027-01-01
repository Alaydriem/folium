use reqwest::{Client, RequestBuilder, header};
use serde_json::{Map, Value, json};

// The PostHog project that gets the usage events.
pub struct PosthogTarget {
    url: String,
    key: String,
}

impl PosthogTarget {
    pub fn new(host: &str, key: String) -> Self {
        Self {
            url: format!("{}/batch/", host.trim().trim_end_matches('/')),
            key,
        }
    }

    // None for a file that is not one event, which can never be sent.
    pub fn request(&self, client: &Client, event: &[u8]) -> Option<RequestBuilder> {
        let mut event: Map<String, Value> = serde_json::from_slice(event).ok()?;
        let properties = event
            .entry("properties")
            .or_insert_with(|| json!({}))
            .as_object_mut()?;
        // No profile of a person, and no place from the address of the request.
        properties.insert("$process_person_profile".to_string(), false.into());
        properties.insert("$geoip_disable".to_string(), true.into());
        let body = json!({ "api_key": self.key, "batch": [event] });
        Some(
            client
                .post(&self.url)
                .header(header::CONTENT_TYPE, "application/json")
                .body(body.to_string()),
        )
    }
}
