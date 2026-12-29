use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::VersionPart;

// The text of one version with its marks. Without the removed parts it is that version, with
// LF line ends.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct VersionText {
    pub parts: Vec<VersionPart>,
}
