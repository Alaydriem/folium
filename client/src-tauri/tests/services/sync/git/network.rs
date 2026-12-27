use std::net::TcpListener;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use common::errors::SyncError;
use common::structs::sync::backend::Credentials;
use common::traits::SyncBackend;
use folium_lib::services::sync::{GitNetwork, NetworkLimits, SyncBackendType};

use super::sandbox::Sandbox;

// A server on this PC that takes a connection and then says nothing.
struct Silent {
    port: u16,
}

impl Silent {
    fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        let port = listener.local_addr().expect("address").port();
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for stream in listener.incoming() {
                held.push(stream);
            }
        });
        Self { port }
    }

    fn short_limits() {
        GitNetwork::install(NetworkLimits {
            connect: Duration::from_secs(1),
            idle: Duration::from_secs(2),
        });
    }

    // Fails the test instead of hanging it when nothing gives up.
    fn clone_from(url: String, root: std::path::PathBuf) -> SyncError {
        let (send, receive) = mpsc::channel();
        std::thread::spawn(move || {
            let result = SyncBackendType::clone_to(&url, &root, Credentials::default());
            let _ = send.send(result.err());
        });
        receive
            .recv_timeout(Duration::from_secs(20))
            .expect("the clone never ended")
            .expect("an error")
    }
}

#[test]
fn a_web_server_that_never_answers_is_given_up() {
    let sandbox = Sandbox::new(false);
    Silent::short_limits();
    let server = Silent::start();
    let root = sandbox.path().join("c");

    let error = Silent::clone_from(
        format!("http://127.0.0.1:{}/r.git", server.port),
        root.clone(),
    );

    assert!(matches!(error, SyncError::Network(_)), "{error:?}");
    assert!(!root.exists());
}

#[test]
fn a_git_server_that_never_answers_is_given_up() {
    let sandbox = Sandbox::new(false);
    Silent::short_limits();
    let server = Silent::start();

    let error = Silent::clone_from(
        format!("git://127.0.0.1:{}/r.git", server.port),
        sandbox.path().join("c"),
    );

    assert!(matches!(error, SyncError::Network(_)), "{error:?}");
}

#[test]
fn a_fetch_from_a_silent_server_ends_and_leaves_the_repo_usable() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    // Before the first clone: the first limits of a process are the ones it keeps.
    Silent::short_limits();
    let mut pc = sandbox.device("PC");
    let server = Silent::start();
    let url = format!("http://127.0.0.1:{}/r.git", server.port);
    pc.git(&["remote", "set-url", "origin", &url]);
    pc.reopen();
    let started = Instant::now();

    let error = pc.backend.fetch().expect_err("no answer");

    assert!(matches!(error, SyncError::Network(_)), "{error:?}");
    assert!(started.elapsed() < Duration::from_secs(15));
    pc.write("a.md", "changed\n");
    assert!(pc.commit().is_some());
}

#[test]
fn a_stopping_app_ends_a_transfer() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("b.md", "b\n");
    phone.sync();
    let before = pc.git(&["rev-parse", "origin/main"]);

    GitNetwork::stop();
    // Nothing starts again: a server sees no connection.
    let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
    listener.set_nonblocking(true).expect("nonblocking");
    let port = listener.local_addr().expect("address").port();
    let url = format!("http://127.0.0.1:{port}/r.git");
    pc.git(&["remote", "add", "late", &url]);
    pc.git(&["config", "branch.main.remote", "late"]);
    pc.reopen();
    assert_eq!(pc.backend.fetch(), Err(SyncError::Stopped));
    std::thread::sleep(Duration::from_secs(1));
    assert!(listener.accept().is_err(), "a transfer started");
    pc.git(&["config", "branch.main.remote", "origin"]);
    pc.reopen();

    assert_eq!(pc.backend.fetch(), Err(SyncError::Stopped));
    assert_eq!(pc.git(&["rev-parse", "origin/main"]), before);
    let clone = SyncBackendType::clone_to(
        &sandbox.remote_url(),
        &sandbox.path().join("late"),
        Credentials::default(),
    );
    assert_eq!(clone.err(), Some(SyncError::Stopped));
    assert!(!sandbox.path().join("late").exists());
}
