use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::PageFrame;

// An error that nothing caught in the page. It has no field for the words of the error.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct PageFault {
    // The name of the error, such as `TypeError`.
    pub kind: String,
    // In the order of the stack, the newest call first.
    pub frames: Vec<PageFrame>,
}
