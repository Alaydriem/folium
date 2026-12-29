use std::error::Error;
use std::io;

use git2::{ErrorClass, ErrorCode};

// The errors of the web client in the words of git2, so the sync engine sees the ones it knows.
// No text holds an address.
pub(crate) struct HttpFailure;

impl HttpFailure {
    pub fn auth() -> git2::Error {
        git2::Error::new(
            ErrorCode::Auth,
            ErrorClass::Http,
            "the server refused the login",
        )
    }

    pub fn network(text: &str) -> git2::Error {
        git2::Error::new(ErrorCode::GenericError, ErrorClass::Http, text)
    }

    // Trying again does not help here, so it must not look like a lost connection.
    pub fn refused(text: &str) -> git2::Error {
        git2::Error::new(ErrorCode::GenericError, ErrorClass::Repository, text)
    }

    pub fn no_repo() -> git2::Error {
        git2::Error::new(
            ErrorCode::NotFound,
            ErrorClass::Http,
            "the server has no git repository at this address",
        )
    }

    pub fn status(status: u16, with_login: bool) -> git2::Error {
        match status {
            401 => Self::auth(),
            403 if with_login => git2::Error::new(
                ErrorCode::Auth,
                ErrorClass::Http,
                "the server refused the login with status 403",
            ),
            404 | 410 => Self::no_repo(),
            408 | 429 | 500..=599 => Self::network(&format!("the server answered {status}")),
            _ => Self::refused(&format!("the server answered {status}")),
        }
    }

    // Both web clients say the status of a refused request only in their words, at the end. It
    // then gets the meaning that the status has here. None when the words end with no 4xx.
    pub fn of_words(error: &git2::Error) -> Option<git2::Error> {
        let status = error
            .message()
            .rsplit_once(' ')
            .filter(|(words, _)| {
                words.ends_with("status code:") || words.ends_with("the server answered")
            })
            .and_then(|(_, status)| status.parse::<u16>().ok());
        status
            .filter(|status| (400..500).contains(status))
            .map(|status| Self::status(status, true))
    }

    // The cause is at the end of the chain, for example a certificate that is not trusted.
    pub fn web(error: reqwest::Error) -> git2::Error {
        let error = error.without_url();
        let mut text = error.to_string();
        let mut cause = error.source();
        while let Some(inner) = cause {
            text = format!("{text}: {inner}");
            cause = inner.source();
        }
        Self::network(&text)
    }

    pub fn io(error: git2::Error) -> io::Error {
        io::Error::other(error.message().to_string())
    }
}
