use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::broadcast;

// What the fake server says to the next requests.
#[derive(Default)]
pub struct Says {
    // In place of the stream of rings.
    pub listen: Option<String>,
    // The status of each ring, first come first, then 204.
    pub rings: Vec<u16>,
    // Takes each ring and never answers it.
    pub deaf_to_rings: bool,
    // How long the server takes to answer a device that leaves.
    pub leave_takes: Duration,
}

// A server that says what a test wants, also what a broken or hostile one would.
pub struct FakeServer {
    pub address: String,
    pub requests: Arc<Mutex<Vec<String>>>,
    pub says: Arc<Mutex<Says>>,
    // What goes down the open streams. None ends them.
    lines: broadcast::Sender<Option<String>>,
    task: tokio::task::JoinHandle<()>,
}

impl FakeServer {
    pub async fn open() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let address = format!("http://{}", listener.local_addr().expect("address"));
        let requests = Arc::new(Mutex::new(Vec::new()));
        let says = Arc::new(Mutex::new(Says::default()));
        let (lines, _) = broadcast::channel(64);
        let (seen, told, sender) = (requests.clone(), says.clone(), lines.clone());
        let task = tokio::spawn(async move {
            while let Ok((socket, _)) = listener.accept().await {
                let answer = Self::answer(socket, seen.clone(), told.clone(), sender.subscribe());
                tokio::spawn(answer);
            }
        });
        Self {
            address,
            requests,
            says,
            lines,
            task,
        }
    }

    pub fn send(&self, line: &str) {
        let _ = self.lines.send(Some(format!("{line}\n")));
    }

    // Bytes with no end of line.
    pub fn send_part(&self, part: &str) {
        let _ = self.lines.send(Some(part.to_string()));
    }

    pub fn end_streams(&self) {
        let _ = self.lines.send(None);
    }

    // The requests for one path.
    pub fn asked(&self, start: &str) -> Vec<String> {
        let requests = self.requests.lock();
        requests
            .iter()
            .filter(|request| request.starts_with(start))
            .cloned()
            .collect()
    }

    async fn request(socket: &mut TcpStream) -> Option<String> {
        let mut read = Vec::new();
        let mut buffer = [0u8; 4096];
        loop {
            let count = socket.read(&mut buffer).await.ok()?;
            if count == 0 {
                return None;
            }
            read.extend_from_slice(&buffer[..count]);
            let text = String::from_utf8_lossy(&read).into_owned();
            let Some((head, body)) = text.split_once("\r\n\r\n") else {
                continue;
            };
            let length = head
                .lines()
                .filter_map(|line| line.split_once(':'))
                .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
                .map_or(0, |(_, value)| value.trim().parse().unwrap_or(0));
            if body.len() >= length {
                return Some(text);
            }
        }
    }

    async fn answer(
        mut socket: TcpStream,
        requests: Arc<Mutex<Vec<String>>>,
        says: Arc<Mutex<Says>>,
        mut lines: broadcast::Receiver<Option<String>>,
    ) {
        let Some(request) = Self::request(&mut socket).await else {
            return;
        };
        requests.lock().push(request.clone());
        if request.starts_with("POST /ring/") && says.lock().deaf_to_rings {
            std::future::pending::<()>().await;
        }
        if request.starts_with("DELETE /me") {
            let takes = says.lock().leave_takes;
            tokio::time::sleep(takes).await;
        }
        let plain = |status: u16, body: &str| {
            format!(
                "HTTP/1.1 {status} X\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
                body.len()
            )
        };
        let answer = if request.starts_with("POST /join") {
            plain(200, r#"{"key":"made-up-key"}"#)
        } else if request.starts_with("POST /ring/") {
            let mut says = says.lock();
            let status = match says.rings.is_empty() {
                true => 204,
                false => says.rings.remove(0),
            };
            plain(status, "")
        } else if request.starts_with("POST /listen") {
            let instead = says.lock().listen.clone();
            match instead {
                Some(instead) => instead,
                None => {
                    let head = "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n.\n";
                    if socket.write_all(head.as_bytes()).await.is_err() {
                        return;
                    }
                    while let Ok(Some(line)) = lines.recv().await {
                        if socket.write_all(line.as_bytes()).await.is_err() {
                            return;
                        }
                    }
                    return;
                }
            }
        } else {
            plain(204, "")
        };
        let _ = socket.write_all(answer.as_bytes()).await;
    }
}

impl Drop for FakeServer {
    fn drop(&mut self) {
        self.task.abort();
    }
}
