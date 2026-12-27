use std::time::Duration;

use folium_lib::services::remote_images::ImageBody;

// A body that gives its parts in turn.
pub struct Parts {
    pub parts: Vec<Vec<u8>>,
    // True: the server never stops and never sends.
    pub stalls: bool,
}

impl ImageBody for Parts {
    async fn chunk(&mut self) -> Result<Option<Vec<u8>>, anyhow::Error> {
        if self.stalls {
            tokio::time::sleep(Duration::from_secs(3600)).await;
        }
        Ok((!self.parts.is_empty()).then(|| self.parts.remove(0)))
    }
}
