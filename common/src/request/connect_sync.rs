use std::fmt;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

// Gives a notebook that is only on this device an address and a token.
#[derive(Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct ConnectSync {
    pub repo_id: String,
    pub address: String,
    // None for an address that uses the key of this computer.
    pub token: Option<String>,
}

// Written by hand: the token must not reach a log, and an address can hold one.
impl fmt::Debug for ConnectSync {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ConnectSync")
            .field("repo_id", &self.repo_id)
            .field("token", &self.token.as_ref().map(|_| "***"))
            .finish_non_exhaustive()
    }
}
