use std::time::Duration;

use axum::body::Body;
use http_body_util::BodyExt;
use tokio::time::{Instant, timeout_at};

// The stream of one device, line by line.
pub struct LineReader {
    body: Body,
    buffer: String,
    ended: bool,
}

impl LineReader {
    pub fn new(body: Body) -> Self {
        Self {
            body,
            buffer: String::new(),
            ended: false,
        }
    }

    // The next line, or None when the server ended the stream.
    pub async fn line(&mut self) -> Option<String> {
        loop {
            if let Some(end) = self.buffer.find('\n') {
                let line = self.buffer[..end].to_owned();
                self.buffer.drain(..=end);
                return Some(line);
            }
            if self.ended {
                return None;
            }
            let Some(frame) = self.body.frame().await else {
                self.ended = true;
                return None;
            };
            let frame = frame.unwrap();
            if let Ok(data) = frame.into_data() {
                self.buffer.push_str(std::str::from_utf8(&data).unwrap());
            }
        }
    }

    // Every ring that comes in the given time, signs of life left out.
    pub async fn rings(&mut self, time: Duration) -> Vec<String> {
        let end = Instant::now() + time;
        let mut rings = Vec::new();
        while let Ok(Some(line)) = timeout_at(end, self.line()).await {
            if line != "." {
                rings.push(line);
            }
        }
        rings
    }

    // Whether the server ends the stream within the given time.
    pub async fn ends_within(&mut self, time: Duration) -> bool {
        let end = Instant::now() + time;
        loop {
            match timeout_at(end, self.line()).await {
                Ok(None) => return true,
                Ok(Some(_)) => {}
                Err(_) => return false,
            }
        }
    }
}
