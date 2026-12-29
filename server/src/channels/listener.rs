use std::collections::HashSet;
use std::sync::Arc;

use tokio_util::sync::CancellationToken;

use super::ChannelName;

// The open stream of one device.
pub struct Listener {
    pub person: i64,
    pub number: u64,
    pub channels: Arc<HashSet<ChannelName>>,
    pub stop: CancellationToken,
}
