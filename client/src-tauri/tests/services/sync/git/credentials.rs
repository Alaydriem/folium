use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use common::errors::SyncError;
use common::structs::sync::backend::Credentials;
use common::traits::SyncBackend;
use folium_lib::services::sync::SyncBackendType;

use super::sandbox::Sandbox;

const TOKEN: &str = "s3cret-Token-value";

// An HTTP server on this PC that asks for a password and notes what it was given.
pub(crate) struct Refusing {
    pub(crate) port: u16,
    pub(crate) seen: Arc<Mutex<Vec<String>>>,
}

impl Refusing {
    pub(crate) fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        let port = listener.local_addr().expect("address").port();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let record = seen.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { break };
                let mut request = [0u8; 4096];
                let read = stream.read(&mut request).unwrap_or(0);
                let text = String::from_utf8_lossy(&request[..read]).into_owned();
                record.lock().expect("lock").extend(
                    text.lines()
                        .filter(|l| l.starts_with("Authorization:"))
                        .map(str::to_string),
                );
                let _ = stream.write_all(
                    b"HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"t\"\r\n\
                      Content-Length: 0\r\nConnection: close\r\n\r\n",
                );
            }
        });
        Self { port, seen }
    }
}

#[test]
fn token_never_appears_in_errors() {
    let sandbox = Sandbox::new(false);
    let server = Refusing::start();
    let with_password = format!("http://someone:{TOKEN}@127.0.0.1:{}/repo.git", server.port);
    let closed = format!("http://someone:{TOKEN}@127.0.0.1:1/repo.git");

    for (i, url) in [with_password, closed].iter().enumerate() {
        let root = sandbox.path().join(format!("clone{i}"));
        let error = SyncBackendType::clone_to(url, &root, Credentials::default())
            .err()
            .expect("an error");
        for shown in [error.to_string(), format!("{error:?}")] {
            assert!(!shown.contains(TOKEN), "{shown}");
        }
    }
    // The password in the address was used, so it was taken out and not lost.
    assert!(!server.seen.lock().expect("lock").is_empty());

    let credentials = Credentials {
        username: Some("someone".into()),
        token: Some(TOKEN.into()),
    };
    assert!(!format!("{credentials:?}").contains(TOKEN));
}

#[test]
fn a_password_in_an_address_is_not_saved_or_shown() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let server = Refusing::start();
    let url = format!("http://someone:{TOKEN}@127.0.0.1:{}/repo.git", server.port);
    pc.git(&["remote", "set-url", "origin", &url]);
    pc.reopen();

    let error = pc.backend.fetch().expect_err("refused");

    assert_eq!(error, SyncError::Auth);
    assert!(!format!("{:?}", pc.backend.lock_state()).contains(TOKEN));
}

#[test]
fn the_token_is_sent_and_a_refusal_is_an_auth_error() {
    let sandbox = Sandbox::new(false);
    let server = Refusing::start();
    let url = format!("http://127.0.0.1:{}/repo.git", server.port);
    let credentials = Credentials {
        username: None,
        token: Some(TOKEN.into()),
    };

    let error = SyncBackendType::clone_to(&url, &sandbox.path().join("c"), credentials);

    assert_eq!(error.err(), Some(SyncError::Auth));
    assert_eq!(server.seen.lock().expect("lock").len(), 1);
    assert!(!sandbox.path().join("c/.git").exists());
}

// A credential helper is used when there is no token.
#[cfg(windows)]
#[test]
fn a_credential_helper_answers_when_there_is_no_token() {
    let sandbox = Sandbox::new(false);
    let helper = sandbox.path().join("helper.cmd");
    std::fs::write(
        &helper,
        "@echo off\r\necho username=helped\r\necho password=fromhelper\r\n",
    )
    .expect("helper");
    let config = sandbox.path().join("home/.gitconfig");
    let mut text = std::fs::read_to_string(&config).expect("config");
    text.push_str(&format!(
        "[credential]\n\thelper = {}\n",
        helper.to_string_lossy().replace('\\', "/")
    ));
    std::fs::write(&config, text).expect("config");
    let server = Refusing::start();
    let url = format!("http://127.0.0.1:{}/repo.git", server.port);

    let error = SyncBackendType::clone_to(&url, &sandbox.path().join("c"), Credentials::default());

    assert_eq!(error.err(), Some(SyncError::Auth));
    // Base64 of "helped:fromhelper".
    assert_eq!(
        *server.seen.lock().expect("lock"),
        ["Authorization: Basic aGVscGVkOmZyb21oZWxwZXI="]
    );
}

// A read-only clone of a real repo over HTTPS. It runs only when an address is given.
#[test]
fn a_public_repo_clones_over_https() {
    let Ok(url) = std::env::var("FOLIUM_CLONE_URL") else {
        println!("NOT RUN: no clone over HTTPS was checked, since FOLIUM_CLONE_URL is not set");
        return;
    };
    let dir = tempfile::tempdir().expect("temp");
    let root = dir.path().join("clone");

    let backend = SyncBackendType::clone_to(&url, &root, Credentials::default()).expect("clone");

    let history = backend.history(3).expect("history");
    let files = std::fs::read_dir(&root).expect("root").count();
    let report = format!(
        "cloned {url}\nentries in the root folder: {files}\nstate: {:?}\nnewest commit: {}\n",
        backend.lock_state().expect("state"),
        history[0].id
    );
    println!("{report}");
    if let Ok(out) = std::env::var("FOLIUM_CLONE_REPORT") {
        std::fs::write(out, report).expect("report");
    }
}

#[test]
fn a_token_given_as_the_user_name_is_not_saved_or_shown() {
    let sandbox = Sandbox::new(false);
    let server = Refusing::start();
    let token = format!("ghp_{TOKEN}");
    let url = format!("http://{token}@127.0.0.1:{}/repo.git", server.port);

    let error = SyncBackendType::clone_to(&url, &sandbox.path().join("c"), Credentials::default())
        .err()
        .expect("refused");

    assert!(!format!("{error} {error:?}").contains(&token));
    assert_eq!(server.seen.lock().expect("lock").len(), 1);
}

// A repo can come from a zip file or a shared folder, with any config.
#[cfg(windows)]
#[test]
fn a_helper_that_only_the_repo_names_is_not_run() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let ran = sandbox.path().join("ran");
    let helper = sandbox.path().join("helper.cmd");
    std::fs::write(
        &helper,
        format!("@echo off\r\necho x > \"{}\"\r\n", ran.display()),
    )
    .expect("helper");
    let helper = helper.to_string_lossy().replace('\\', "/");
    pc.git(&["config", "credential.helper", &helper]);
    let server = Refusing::start();
    pc.git(&[
        "remote",
        "set-url",
        "origin",
        &format!("http://127.0.0.1:{}/r.git", server.port),
    ]);
    pc.reopen();

    assert_eq!(pc.backend.fetch(), Err(SyncError::Auth));

    assert!(!ran.exists());
}

#[test]
fn a_host_that_only_starts_like_this_device_gets_no_token_over_plain_http() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let server = Refusing::start();
    // A name under localhost still reaches this device, but it is not the name `localhost`.
    let url = format!("http://localhost.evil.invalid:{}/r.git", server.port);
    pc.git(&[
        "config",
        "http.proxy",
        &format!("http://127.0.0.1:{}", server.port),
    ]);
    pc.git(&["remote", "set-url", "origin", &url]);
    pc.reopen();
    pc.backend.set_credentials(Credentials {
        username: None,
        token: Some(TOKEN.into()),
    });

    let _ = pc.backend.fetch();

    let seen = server.seen.lock().expect("lock");
    assert!(seen.is_empty(), "{seen:?}");
}
