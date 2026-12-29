use serde::{Deserialize, Serialize};
use ts_rs::TS;

// Why the setup of sync did not work. No text holds an address or a token.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum SetupFailure {
    // The server refused the token, or none was given and the server wants one.
    Token { missing: bool },
    // The server did not take a key of this computer.
    Key,
    Unreachable { host: String },
    // There are other notes at the address.
    Occupied,
    NoRepository,
    Certificate,
    Address { message: String },
    Other { message: String },
}
