use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};

use super::server_request::ServerRequest;

// A report service on this device. It keeps each request that came.
pub struct ReportServer {
    port: u16,
    seen: Arc<Mutex<Vec<ServerRequest>>>,
}

impl ReportServer {
    // `answer` gets the number of the request, from 0, and gives the status line and headers.
    pub fn answering(answer: impl Fn(usize) -> String + Send + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        let port = listener.local_addr().expect("address").port();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let record = seen.clone();
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let Some(request) = Self::read(&stream) else {
                    continue;
                };
                let number = {
                    let mut record = record.lock().expect("lock");
                    record.push(request);
                    record.len() - 1
                };
                let reply = format!(
                    "HTTP/1.1 {}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    answer(number)
                );
                let _ = stream.write_all(reply.as_bytes());
            }
        });
        Self { port, seen }
    }

    pub fn status(line: &'static str) -> Self {
        Self::answering(move |_| line.to_string())
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn seen(&self) -> Vec<ServerRequest> {
        self.seen.lock().expect("lock").clone()
    }

    fn read(stream: &TcpStream) -> Option<ServerRequest> {
        let mut reader = BufReader::new(stream);
        let mut head = Vec::new();
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).ok()?;
            match line.trim_end() {
                "" => break,
                line => head.push(line.to_string()),
            }
        }
        let size = head
            .iter()
            .filter_map(|line| line.split_once(": "))
            .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
            .and_then(|(_, value)| value.parse().ok())
            .unwrap_or(0);
        let mut body = vec![0; size];
        reader.read_exact(&mut body).ok()?;
        Some(ServerRequest {
            head,
            body: String::from_utf8(body).ok()?,
        })
    }
}
