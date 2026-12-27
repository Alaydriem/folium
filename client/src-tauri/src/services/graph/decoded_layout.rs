use std::collections::BTreeMap;

use common::structs::GraphLayout;
use serde_json::Value;

// A layout file as it was read.
#[derive(Debug, Default)]
pub struct DecodedLayout {
    pub layout: GraphLayout,
    // The keys that this version does not know.
    pub other: BTreeMap<String, Value>,
    // An item could not be read, so writing the layout back loses it.
    pub lossy: bool,
}
