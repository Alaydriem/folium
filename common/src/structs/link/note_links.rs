use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::Link;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct NoteLinks {
    pub outgoing: Vec<Link>,
    pub incoming: Vec<Link>,
}
