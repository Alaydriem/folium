use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};

use super::web_request::WebRequest;

// An HTTP git server on this device. The git program does the git part, over the bare repo of a
// sandbox, which is served as `/repo.git`.
pub struct WebServer {
    port: u16,
    seen: Arc<Mutex<Vec<WebRequest>>>,
}

impl WebServer {
    // `login` is the header value it asks for.
    pub fn git(remote: PathBuf, login: Option<&'static str>) -> Self {
        Self::answering(move |request| {
            if login.is_some() && request.login.as_deref() != login {
                return Self::reply(
                    "401 Unauthorized",
                    "WWW-Authenticate: Basic realm=\"t\"",
                    b"",
                );
            }
            Self::serve(&remote, request)
        })
    }

    pub fn status(line: &'static str) -> Self {
        Self::answering(move |_| Self::reply(line, "X-Test: 1", b""))
    }

    // Asks for a login first, and then sends every request to the same path at another place.
    pub fn moving_to(place: String, asks: bool) -> Self {
        Self::answering(move |request| {
            if asks && request.login.is_none() {
                return Self::reply(
                    "401 Unauthorized",
                    "WWW-Authenticate: Basic realm=\"t\"",
                    b"",
                );
            }
            let location = format!("Location: {place}{}", request.target);
            Self::reply("302 Found", &location, b"")
        })
    }

    pub fn answering(answer: impl Fn(&WebRequest) -> Vec<u8> + Send + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        let port = listener.local_addr().expect("address").port();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let record = seen.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                Self::handle(stream, &record, &answer);
            }
        });
        Self { port, seen }
    }

    pub fn origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    pub fn url(&self) -> String {
        format!("{}/repo.git", self.origin())
    }

    pub fn seen(&self) -> Vec<WebRequest> {
        self.seen.lock().expect("lock").clone()
    }

    // The logins it was given, in the order of the requests that held one.
    pub fn logins(&self) -> Vec<String> {
        self.seen().into_iter().filter_map(|r| r.login).collect()
    }

    pub fn serve(remote: &Path, request: &WebRequest) -> Vec<u8> {
        let path = request.target.split('?').next().unwrap_or_default();
        let service = match request.target.rsplit_once(['=', '/']) {
            Some((_, name @ ("git-upload-pack" | "git-receive-pack"))) => name,
            _ => return Self::reply("404 Not Found", "X-Test: 1", b""),
        };
        let short = service.trim_start_matches("git-");
        match (request.method.as_str(), path) {
            ("GET", "/repo.git/info/refs") => {
                let line = format!("# service={service}\n");
                let mut body = format!("{:04x}{line}0000", line.len() + 4).into_bytes();
                body.extend(Self::run(
                    &[short, "--stateless-rpc", "--advertise-refs"],
                    remote,
                    b"",
                ));
                let kind = format!("Content-Type: application/x-{service}-advertisement");
                Self::reply("200 OK", &kind, &body)
            }
            ("POST", "/repo.git/git-upload-pack" | "/repo.git/git-receive-pack") => {
                let body = Self::run(&[short, "--stateless-rpc"], remote, &request.body);
                let kind = format!("Content-Type: application/x-{service}-result");
                Self::reply("200 OK", &kind, &body)
            }
            _ => Self::reply("404 Not Found", "X-Test: 1", b""),
        }
    }

    pub fn reply(status: &str, header: &str, body: &[u8]) -> Vec<u8> {
        let mut out = format!(
            "HTTP/1.1 {status}\r\n{header}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        )
        .into_bytes();
        out.extend_from_slice(body);
        out
    }

    fn handle(
        mut stream: TcpStream,
        record: &Mutex<Vec<WebRequest>>,
        answer: &impl Fn(&WebRequest) -> Vec<u8>,
    ) {
        if let Some(request) = WebRequest::read(&stream) {
            record.lock().expect("lock").push(request.clone());
            let _ = stream.write_all(&answer(&request));
        }
    }

    fn run(arguments: &[&str], remote: &Path, input: &[u8]) -> Vec<u8> {
        let mut child = Command::new("git")
            .args(arguments)
            .arg(remote)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", remote.join("no-config"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("git");
        let mut stdin = child.stdin.take().expect("stdin");
        let input = input.to_vec();
        let writer = std::thread::spawn(move || {
            let _ = stdin.write_all(&input);
        });
        let output = child.wait_with_output().expect("output");
        writer.join().expect("writer");
        output.stdout
    }
}
