use std::net::TcpListener;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use common::errors::SyncError;
use common::structs::sync::backend::{Credentials, PushResult, PushWatch};
use common::traits::SyncBackend;
use folium_lib::services::sync::{
    GitNetwork, HttpTransport, NetworkLimits, PlainHttp, SyncBackendType,
};

use super::web_server::WebServer;
use crate::services::sync::git::sandbox::Sandbox;

const TOKEN: &str = "s3cret-Token-value";
// Base64 of "git:s3cret-Token-value".
const LOGIN: &str = "Basic Z2l0OnMzY3JldC1Ub2tlbi12YWx1ZQ==";

struct Phone {
    sandbox: Sandbox,
}

impl Phone {
    fn new() -> Self {
        let phone = Self {
            sandbox: Sandbox::new(false),
        };
        HttpTransport::install(PlainHttp::ThisDevice).expect("install");
        phone.sandbox.seed(&[("a.md", b"a\n")]);
        phone
    }

    fn credentials() -> Credentials {
        Credentials {
            username: None,
            token: Some(TOKEN.into()),
        }
    }

    fn clone(&self, url: &str, credentials: Credentials) -> Result<SyncBackendType, SyncError> {
        let result =
            SyncBackendType::clone_to(url, &self.sandbox.path().join("phone"), credentials);
        if let Err(error) = &result {
            assert!(!format!("{error} {error:?}").contains(TOKEN), "{error:?}");
        }
        result
    }

    fn refused(&self, url: &str, credentials: Credentials) -> SyncError {
        self.clone(url, credentials).err().expect("an error")
    }

    // Changes a file and sends it.
    fn send(&self, backend: &mut SyncBackendType, bytes: &[u8]) -> Result<PushResult, SyncError> {
        std::fs::write(self.sandbox.path().join("phone/b.md"), bytes).expect("write");
        backend.scan().expect("scan");
        backend.commit("Update", "Phone", &[]).expect("commit");
        let tip = backend.outgoing().expect("outgoing").tip.expect("a commit");
        backend.push(&tip, &PushWatch::silent())
    }
}

#[test]
fn a_repo_is_cloned_changed_and_fetched_with_a_token() {
    let phone = Phone::new();
    let server = WebServer::git(phone.sandbox.remote(), Some(LOGIN));

    let mut backend = phone
        .clone(&server.url(), Phone::credentials())
        .expect("clone");
    let pushed = phone.send(&mut backend, b"b\n").expect("push");

    assert_eq!(pushed, PushResult::Pushed);
    let mut pc = phone.sandbox.device("PC");
    assert_eq!(pc.text("a.md"), "a\n");
    assert_eq!(pc.text("b.md"), "b\n");
    pc.write("c.md", "c\n");
    pc.sync();
    backend.fetch().expect("fetch");
    let tip = backend.incoming().expect("incoming").tip.expect("news");
    backend.merge("Phone", &tip).expect("merge");
    assert!(phone.sandbox.path().join("phone/c.md").exists());
}

#[test]
fn a_large_push_is_sent_in_parts_and_arrives_whole() {
    let phone = Phone::new();
    let server = WebServer::git(phone.sandbox.remote(), None);
    let mut backend = phone
        .clone(&server.url(), Credentials::default())
        .expect("clone");
    // Numbers that do not compress well.
    let mut state = 1u64;
    let bytes: Vec<u8> = (0..3_000_000)
        .map(|_| {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (state >> 56) as u8
        })
        .collect();

    let pushed = phone.send(&mut backend, &bytes).expect("push");

    assert_eq!(pushed, PushResult::Pushed);
    assert!(server.seen().iter().any(|request| request.in_parts));
    let remote = phone.sandbox.device("PC");
    assert!(remote.read("b.md") == bytes);
}

#[test]
fn another_server_never_gets_the_token() {
    let phone = Phone::new();
    let other = WebServer::git(phone.sandbox.remote(), None);
    let first = WebServer::moving_to(other.origin(), true);

    phone
        .clone(&first.url(), Phone::credentials())
        .expect("clone");

    assert_eq!(first.logins(), [LOGIN]);
    // It answered the refs and the files.
    assert!(other.seen().len() >= 2);
    assert!(other.logins().is_empty(), "{:?}", other.logins());
}

#[test]
fn another_server_that_asks_for_a_login_gets_none() {
    let phone = Phone::new();
    let other = WebServer::git(phone.sandbox.remote(), Some(LOGIN));
    let first = WebServer::moving_to(other.origin(), true);

    let error = phone.refused(&first.url(), Phone::credentials());

    assert_eq!(error, SyncError::Auth);
    assert!(other.logins().is_empty(), "{:?}", other.logins());
}

#[test]
fn a_repo_with_a_new_name_on_the_same_server_keeps_the_token() {
    let phone = Phone::new();
    let remote = phone.sandbox.remote();
    let server = WebServer::answering(move |request| {
        if request.login.as_deref() != Some(LOGIN) {
            return WebServer::reply("401 Unauthorized", "X-Test: 1", b"");
        }
        match request.target.strip_prefix("/old.git") {
            Some(rest) => {
                let location = format!("Location: /repo.git{rest}");
                WebServer::reply("301 Moved Permanently", &location, b"")
            }
            None => WebServer::serve(&remote, request),
        }
    });

    phone
        .clone(
            &format!("{}/old.git", server.origin()),
            Phone::credentials(),
        )
        .expect("clone");

    let posts: Vec<_> = server
        .seen()
        .into_iter()
        .filter(|request| request.method == "POST")
        .collect();
    assert!(!posts.is_empty());
    assert!(posts.iter().all(|r| r.target.starts_with("/repo.git/")));
}

#[test]
fn redirects_without_an_end_are_given_up() {
    let phone = Phone::new();
    let server = WebServer::moving_to(String::new(), false);

    let error = phone.refused(&server.url(), Credentials::default());

    assert!(matches!(error, SyncError::Git(_)), "{error:?}");
    assert_eq!(server.seen().len(), 6);
}

#[test]
fn a_redirect_to_plain_http_elsewhere_is_not_followed() {
    let phone = Phone::new();
    let server = WebServer::moving_to("http://example.invalid".to_string(), false);

    let error = phone.refused(&server.url(), Credentials::default());

    assert_eq!(
        error,
        SyncError::Git("git needs an https address".to_string())
    );
}

#[test]
fn a_push_that_the_server_forbids_is_told_apart_from_a_refused_login() {
    let phone = Phone::new();
    let remote = phone.sandbox.remote();
    let whole = Arc::new(AtomicBool::new(true));
    let now = whole.clone();
    // It says no at the question of the push, or only at the upload.
    let server = WebServer::answering(move |request| {
        let push = request.target.contains("git-receive-pack");
        if push && (now.load(Ordering::SeqCst) || request.method == "POST") {
            return WebServer::reply("403 Forbidden", "X-Test: 1", b"");
        }
        if request.login.as_deref() != Some(LOGIN) {
            let asks = "WWW-Authenticate: Basic realm=\"t\"";
            return WebServer::reply("401 Unauthorized", asks, b"");
        }
        WebServer::serve(&remote, request)
    });
    let mut backend = phone
        .clone(&server.url(), Phone::credentials())
        .expect("clone");

    let at_the_question = phone.send(&mut backend, b"b\n");
    whole.store(false, Ordering::SeqCst);
    let at_the_upload = phone.send(&mut backend, b"c\n");

    assert_eq!(at_the_question, Err(SyncError::Forbidden));
    assert_eq!(at_the_upload, Err(SyncError::Forbidden));
}

#[test]
fn a_refused_token_is_sent_once_and_is_an_auth_error() {
    let phone = Phone::new();
    let server = WebServer::status("401 Unauthorized");

    let error = phone.refused(&server.url(), Phone::credentials());

    assert_eq!(error, SyncError::Auth);
    assert_eq!(server.logins(), [LOGIN]);
}

#[test]
fn a_question_for_a_login_without_a_token_is_an_auth_error() {
    let phone = Phone::new();
    let server = WebServer::status("401 Unauthorized");

    let error = phone.refused(&server.url(), Credentials::default());

    assert_eq!(error, SyncError::Auth);
    assert!(server.logins().is_empty());
}

#[test]
fn a_repo_that_is_not_there_does_not_look_like_a_lost_connection() {
    let phone = Phone::new();
    let missing = WebServer::status("404 Not Found");
    let page = WebServer::status("200 OK");

    for server in [missing, page] {
        let error = phone.refused(&server.url(), Credentials::default());
        assert_eq!(error, SyncError::NoRepoThere);
    }
}

#[test]
fn a_server_that_is_down_is_a_network_error() {
    let phone = Phone::new();
    let port = {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        listener.local_addr().expect("address").port()
    };
    let url = format!("http://someone:{TOKEN}@127.0.0.1:{port}/repo.git");
    let busy = WebServer::status("503 Service Unavailable");

    for url in [url, busy.url()] {
        let error = phone.refused(&url, Credentials::default());
        assert!(matches!(error, SyncError::Network(_)), "{error:?}");
    }
}

#[test]
fn a_server_that_never_answers_is_given_up() {
    GitNetwork::install(NetworkLimits {
        connect: Duration::from_secs(1),
        idle: Duration::from_secs(2),
    });
    let phone = Phone::new();
    let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
    let port = listener.local_addr().expect("address").port();
    let started = Instant::now();

    let error = phone.refused(
        &format!("http://127.0.0.1:{port}/repo.git"),
        Credentials::default(),
    );

    assert!(matches!(error, SyncError::Network(_)), "{error:?}");
    assert!(started.elapsed() < Duration::from_secs(10));
}

#[test]
fn a_push_to_a_server_that_reports_nothing_is_not_called_good() {
    let phone = Phone::new();
    let remote = phone.sandbox.remote();
    let server = WebServer::answering(move |request| {
        let mut reply = WebServer::serve(&remote, request);
        let sign = b"report-status";
        if request.target.ends_with("service=git-receive-pack") {
            while let Some(at) = reply.windows(sign.len()).position(|part| part == sign) {
                reply[at] = b'x';
            }
        }
        reply
    });
    let mut backend = phone
        .clone(&server.url(), Credentials::default())
        .expect("clone");

    let result = phone.send(&mut backend, b"b\n");

    let Err(SyncError::Git(text)) = result else {
        panic!("{result:?}");
    };
    // The server refused nothing, so nobody is told that it did.
    assert!(text.starts_with("the server does not report"), "{text}");
}

#[test]
fn the_app_itself_refuses_plain_http() {
    let sandbox = Sandbox::new(false);
    HttpTransport::install(PlainHttp::Refused).expect("install");
    let server = WebServer::git(sandbox.remote(), None);

    let error = SyncBackendType::clone_to(
        &server.url(),
        &sandbox.path().join("phone"),
        Phone::credentials(),
    )
    .err()
    .expect("refused");

    assert_eq!(
        error,
        SyncError::Git("git needs an https address".to_string())
    );
    assert!(server.seen().is_empty());
}
