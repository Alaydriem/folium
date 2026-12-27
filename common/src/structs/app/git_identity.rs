use std::fmt;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

// The name and email that git has on this system, each only when it has one.
#[derive(Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct GitIdentity {
    pub name: Option<String>,
    pub email: Option<String>,
}

// Written by hand: a name and an email address may not reach a log.
impl fmt::Debug for GitIdentity {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("GitIdentity").finish_non_exhaustive()
    }
}
