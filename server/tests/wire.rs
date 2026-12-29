use std::net::SocketAddr;
use std::time::{Duration, SystemTime};

use folium_server::App;
use folium_server::net::Bounds;
use tempfile::TempDir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use tokio::time::timeout;

// A server on a socket of this computer.
pub struct Wire {
    _dir: TempDir,
    pub app: App,
    pub address: SocketAddr,
    pub server: JoinHandle<std::io::Result<()>>,
}

impl Wire {
    // Longer than any bound of these tests, so that an end comes from the server.
    const PATIENCE: Duration = Duration::from_secs(5);

    // Bounds that no test reaches, but the one it sets.
    pub fn wide() -> Bounds {
        let long = Duration::from_secs(60);
        Bounds {
            head_wait: long,
            body_wait: long,
            write_wait: long,
            connections: 100,
            unknown_per_address: 100,
            per_person: 100,
        }
    }

    pub async fn open(bounds: Bounds, behind_proxy: bool) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let app = App::open_within(dir.path(), behind_proxy, bounds).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let served = app.clone();
        let server = tokio::spawn(async move { served.serve(listener).await });
        Self {
            _dir: dir,
            app,
            address,
            server,
        }
    }

    pub async fn connect(&self) -> TcpStream {
        TcpStream::connect(self.address).await.unwrap()
    }

    pub fn request(path: &str, key: Option<&str>, body: &str) -> String {
        let authorization = key
            .map(|key| format!("Authorization: Bearer {key}\r\n"))
            .unwrap_or_default();
        format!(
            "POST {path} HTTP/1.1\r\nHost: x\r\n{authorization}Content-Length: {}\r\n\r\n{body}",
            body.len()
        )
    }

    // What comes until the text is there. Panics when the connection ends first.
    pub async fn read_until(socket: &mut TcpStream, text: &str) -> String {
        let mut answer = String::new();
        let mut buffer = [0u8; 1024];
        while !answer.contains(text) {
            let count = timeout(Self::PATIENCE, socket.read(&mut buffer))
                .await
                .expect("no answer")
                .unwrap();
            assert!(count > 0, "ended after {answer}");
            answer.push_str(std::str::from_utf8(&buffer[..count]).unwrap());
        }
        answer
    }

    // What comes until the server closes. A reset counts as closed.
    pub async fn read_to_end(socket: &mut TcpStream) -> String {
        let mut answer = Vec::new();
        let _ = timeout(Self::PATIENCE, socket.read_to_end(&mut answer))
            .await
            .expect("the server did not close");
        String::from_utf8(answer).unwrap()
    }

    // Whether the server leaves the connection open and says nothing.
    pub async fn stays_open(socket: &mut TcpStream) -> bool {
        let mut buffer = [0u8; 1];
        timeout(Duration::from_millis(300), socket.read(&mut buffer))
            .await
            .is_err()
    }

    pub async fn exchange(socket: &mut TcpStream, request: &str, expect: &str) -> String {
        socket.write_all(request.as_bytes()).await.unwrap();
        Self::read_until(socket, expect).await
    }

    // The key of the first device of a new person.
    pub async fn person(&self) -> String {
        let code = self.app.invites().invite(SystemTime::now()).unwrap().1;
        let body = format!(r#"{{"code":"{code}"}}"#);
        let mut socket = self.connect().await;
        let request = Self::request("/join", None, &body);
        let answer = Self::exchange(&mut socket, &request, "\"}").await;
        answer.split('"').nth(3).unwrap().to_owned()
    }
}
