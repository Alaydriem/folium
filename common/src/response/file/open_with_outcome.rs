use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum OpenWithOutcome {
    // The person was asked for a program.
    Opened,
    // The file is a program or a shortcut. Nothing was asked.
    ProgramRefused,
}
