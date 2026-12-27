use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::link::Link;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct GraphEdge {
    pub a: String,
    pub b: String,
    pub links: Vec<Link>,
}
