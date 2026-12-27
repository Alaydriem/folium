// The desktop has no transport of its own, so these run what libgit2 itself does with a redirect.
use common::structs::sync::backend::Credentials;
use common::traits::SyncBackend;
use folium_lib::services::sync::SyncBackendType;

use super::web_server::WebServer;
use crate::services::sync::git::sandbox::Sandbox;

const TOKEN: &str = "s3cret-Token-value";
// Base64 of "git:s3cret-Token-value".
const LOGIN: &str = "Basic Z2l0OnMzY3JldC1Ub2tlbi12YWx1ZQ==";

struct Desktop {
    sandbox: Sandbox,
}

impl Desktop {
    fn new() -> Self {
        let sandbox = Sandbox::new(false);
        sandbox.seed(&[("a.md", b"a\n")]);
        Self { sandbox }
    }

    fn clones(&self, url: &str) -> bool {
        let credentials = Credentials {
            username: None,
            token: Some(TOKEN.into()),
        };
        SyncBackendType::clone_to(url, &self.sandbox.path().join("pc"), credentials).is_ok()
    }
}

#[test]
fn a_redirect_to_another_server_does_not_take_the_token_there() {
    for first_asks in [true, false] {
        let desktop = Desktop::new();
        let other = WebServer::git(desktop.sandbox.remote(), Some(LOGIN));
        // Another name is another server, also on this device.
        let place = other.origin().replace("127.0.0.1", "localhost");
        let first = WebServer::moving_to(place, first_asks);

        assert!(!desktop.clones(&first.url()));

        assert!(!first.seen().is_empty());
        assert!(
            other.logins().is_empty(),
            "first asks: {first_asks}, logins at the other: {:?}",
            other.logins()
        );
    }
}

// The web client that libgit2 uses on Windows follows only a redirect to an https address.
#[cfg(not(windows))]
#[test]
fn a_redirect_on_the_same_server_keeps_the_token() {
    let desktop = Desktop::new();
    let remote = desktop.sandbox.remote();
    let server = WebServer::answering(move |request| {
        if let Some(rest) = request.target.strip_prefix("/old.git") {
            return WebServer::reply("302 Found", &format!("Location: /repo.git{rest}"), b"");
        }
        if request.login.as_deref() != Some(LOGIN) {
            return WebServer::reply(
                "401 Unauthorized",
                "WWW-Authenticate: Basic realm=\"t\"",
                b"",
            );
        }
        WebServer::serve(&remote, request)
    });

    assert!(desktop.clones(&format!("{}/old.git", server.origin())));
}
