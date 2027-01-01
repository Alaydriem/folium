use reqwest::{Client, RequestBuilder, Url, header};
use serde_json::{Map, Value, json};

// The PostHog project that gets the usage events.
pub struct PosthogTarget {
    url: String,
    key: String,
}

impl PosthogTarget {
    // None for a host that is not an https address. A test build also takes this device.
    pub fn of(host: &str, key: String) -> Option<Self> {
        let address = Url::parse(host).ok()?;
        let here = cfg!(feature = "test-instance")
            && address.scheme() == "http"
            && address.host_str() == Some("127.0.0.1");
        (address.scheme() == "https" || here).then(|| Self {
            url: format!("{}/batch/", host.trim_end_matches('/')),
            key,
        })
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
