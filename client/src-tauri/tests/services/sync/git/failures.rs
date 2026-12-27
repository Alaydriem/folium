use std::io::Read;
use std::net::TcpListener;

use common::errors::SyncError;
use common::structs::sync::backend::Credentials;
use common::traits::SyncBackend;
use folium_lib::services::sync::{GitFailure, SyncBackendType};
use git2::{ErrorClass, ErrorCode};

use super::sandbox::Sandbox;

struct Attempt;

impl Attempt {
    fn clone(url: &str) -> SyncError {
        let sandbox = Sandbox::new(false);
        SyncBackendType::clone_to(url, &sandbox.path().join("c"), Credentials::default())
            .err()
            .expect("an error")
    }

    fn mapped(code: ErrorCode, class: ErrorClass, text: &str) -> SyncError {
        GitFailure::git(git2::Error::new(code, class, text))
    }
}

#[test]
fn a_name_that_is_not_found_is_a_network_error() {
    for url in [
        "http://no-such-host.invalid/r.git",
        "git://no-such-host.invalid/r.git",
    ] {
        let error = Attempt::clone(url);
        assert!(matches!(error, SyncError::Network(_)), "{url}: {error:?}");
    }
}

#[test]
fn a_refused_connection_is_a_network_error() {
    let port = {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        listener.local_addr().expect("address").port()
    };

    let error = Attempt::clone(&format!("http://127.0.0.1:{port}/r.git"));

    assert!(matches!(error, SyncError::Network(_)), "{error:?}");
}

#[test]
fn a_dropped_connection_is_a_network_error() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
    let port = listener.local_addr().expect("address").port();
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let _ = stream.read(&mut [0u8; 1024]);
        }
    });
    for scheme in ["http", "git"] {
        let error = Attempt::clone(&format!("{scheme}://127.0.0.1:{port}/r.git"));
        assert!(
            matches!(error, SyncError::Network(_)),
            "{scheme}: {error:?}"
        );
    }
}

#[test]
fn a_certificate_error_is_told_apart_from_the_network() {
    let windows = Attempt::mapped(
        ErrorCode::Certificate,
        ErrorClass::Http,
        "unknown certificate check failure",
    );
    let other = Attempt::mapped(
        ErrorCode::GenericError,
        ErrorClass::Ssl,
        "the SSL certificate is invalid",
    );

    for error in [windows, other] {
        assert!(matches!(error, SyncError::Certificate(_)), "{error:?}");
    }
}

#[test]
fn a_password_in_an_error_text_is_taken_out() {
    let error = Attempt::mapped(
        ErrorCode::GenericError,
        ErrorClass::Net,
        "cannot reach https://someone:s3cret@example.invalid/r.git",
    );

    assert!(
        !format!("{error} {error:?}").contains("s3cret"),
        "{error:?}"
    );
}
