use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::TextChange;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct VersionPart {
    pub change: TextChange,
    pub text: String,
}
