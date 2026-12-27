use std::io::{BufRead, BufReader, Read};
use std::net::TcpStream;

// One request as the server read it.
#[derive(Debug, Clone)]
pub struct WebRequest {
    pub method: String,
    pub target: String,
    pub login: Option<String>,
    pub in_parts: bool,
    pub body: Vec<u8>,
}

impl WebRequest {
    pub fn read(stream: &TcpStream) -> Option<Self> {
        let mut reader = BufReader::new(stream);
        let mut lines = Vec::new();
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).ok()?;
            match line.trim_end() {
                "" => break,
                line => lines.push(line.to_string()),
            }
        }
        let mut words = lines.first()?.split(' ').map(str::to_string);
        let (method, target) = (words.next()?, words.next()?);
        let header = |name: &str| {
            lines.iter().find_map(|line| {
                let (key, value) = line.split_once(": ")?;
                key.eq_ignore_ascii_case(name).then(|| value.to_string())
            })
        };
        let in_parts = header("transfer-encoding").is_some_and(|value| value == "chunked");
        let mut body = Vec::new();
        if in_parts {
            loop {
                let mut size = String::new();
                reader.read_line(&mut size).ok()?;
                let size = usize::from_str_radix(size.trim_end(), 16).ok()?;
                let mut part = vec![0; size + 2];
                reader.read_exact(&mut part).ok()?;
                if size == 0 {
                    break;
                }
                body.extend_from_slice(&part[..size]);
            }
        } else if let Some(size) = header("content-length") {
            body = vec![0; size.parse().ok()?];
            reader.read_exact(&mut body).ok()?;
        }
        Some(Self {
            method,
            target,
            login: header("authorization"),
            in_parts,
            body,
        })
    }
}
