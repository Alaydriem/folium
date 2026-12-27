use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use folium_lib::services::remote_images::{ImageAnswer, ImageTransport};
use parking_lot::Mutex;
use reqwest::Url;

use super::parts::Parts;
use super::reply::Reply;

// Each address that was asked for, with where to connect.
pub type Asked = Arc<Mutex<Vec<(String, Vec<SocketAddr>)>>>;

// Answers by address, and keeps what it was asked and where it was told to connect.
pub struct Web {
    pub pages: HashMap<&'static str, Reply>,
    pub asked: Asked,
    // How many answers are open now, and the most at one time.
    pub open: Arc<AtomicUsize>,
    pub most: Arc<AtomicUsize>,
}

impl ImageTransport for Web {
    type Body = Parts;

    async fn get(
        &self,
        url: &Url,
        addresses: &[SocketAddr],
    ) -> Result<ImageAnswer<Parts>, anyhow::Error> {
        self.asked
            .lock()
            .push((url.to_string(), addresses.to_vec()));
        let open = self.open.fetch_add(1, Ordering::SeqCst) + 1;
        self.most.fetch_max(open, Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(20)).await;
        self.open.fetch_sub(1, Ordering::SeqCst);
        let reply = self
            .pages
            .get(url.as_str())
            .cloned()
            .unwrap_or(Reply::Status(404));
        let mut answer = ImageAnswer {
            status: 200,
            location: None,
            content_type: None,
            body: Parts {
                parts: Vec::new(),
                stalls: false,
            },
        };
        match reply {
            Reply::Image(kind, parts) => {
                answer.content_type = Some(kind.to_string());
                answer.body.parts = parts;
            }
            Reply::Move(status, location) => {
                answer.status = status;
                answer.location = Some(location.to_string());
            }
            Reply::Status(status) => answer.status = status,
            Reply::Stall => {
                answer.content_type = Some("image/png".to_string());
                answer.body.stalls = true;
            }
        }
        Ok(answer)
    }
}
