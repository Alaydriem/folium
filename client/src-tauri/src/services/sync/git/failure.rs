use std::fmt::Display;

use common::errors::SyncError;
use common::structs::sync::backend::BusyState;
use git2::{ErrorClass, ErrorCode};

use super::redactor::Redactor;

// The one way an error from git or the disk becomes a `SyncError`, with no credential in it.
pub struct Failure;

impl Failure {
    pub fn git(error: git2::Error) -> SyncError {
        match (error.code(), error.class()) {
            (ErrorCode::Locked, ErrorClass::Index) => SyncError::Busy(BusyState::IndexLocked),
            (ErrorCode::Locked, _) => SyncError::Busy(BusyState::Other),
            (ErrorCode::Auth, _) => SyncError::Auth,
            (ErrorCode::Modified, _) => SyncError::RepoMoved,
            (ErrorCode::Certificate, _) => SyncError::Certificate(Redactor::clean(error.message())),
            (_, ErrorClass::Ssl | ErrorClass::Http | ErrorClass::Os)
                if error.message().contains("certificate") =>
            {
                SyncError::Certificate(Redactor::clean(error.message()))
            }
            // The web client of Windows reports a server that cannot be reached as a fault of
            // the system, and only the words tell it from a fault of the disk.
            (_, ErrorClass::Os) if Self::is_unreachable(error.message()) => {
                SyncError::Network(Redactor::clean(error.message()))
            }
            (ErrorCode::NotFound, ErrorClass::Http) => SyncError::NoRepoThere,
            (_, ErrorClass::Http) if error.message().ends_with("status code: 404") => {
                SyncError::NoRepoThere
            }
            // Trying again does not help here, so it is not a lost connection.
            (_, ErrorClass::Net) if error.message().starts_with("cannot redirect from") => {
                SyncError::Git("the server sends this repository to another address".to_string())
            }
            (_, ErrorClass::Net | ErrorClass::Http | ErrorClass::Ssl | ErrorClass::Ssh) => {
                SyncError::Network(Redactor::clean(error.message()))
            }
            _ => SyncError::Git(Redactor::clean(error.message())),
        }
    }

    fn is_unreachable(message: &str) -> bool {
        [
            "failed to send request",
            "failed to receive response",
            "failed to connect",
            "failed to resolve",
        ]
        .iter()
        .any(|start| message.starts_with(start))
    }

    pub(crate) fn io(error: impl Display) -> SyncError {
        SyncError::Io(Redactor::clean(&error.to_string()))
    }
}
