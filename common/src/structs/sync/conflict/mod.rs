pub mod answer;
pub mod side;

pub use answer::ConflictAnswer;
pub use side::ConflictSide;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct Conflict {
    pub path: String,
    pub other_path: String,
    pub mine: ConflictSide,
    pub other: ConflictSide,
}
