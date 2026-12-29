use std::collections::HashSet;
use std::sync::Arc;

use tokio::sync::broadcast;
use tokio_util::sync::CancellationToken;

use super::{ChannelHub, ChannelName, Ring};
use crate::Device;

// The right of one stream to hear its channels. Dropping it ends the listening.
pub struct Subscription {
    hub: ChannelHub,
    pub device: Device,
    number: u64,
    pub channels: Arc<HashSet<ChannelName>>,
    // Cancelled when a newer stream of the device takes over.
    pub stop: CancellationToken,
    pub rings: broadcast::Receiver<Ring>,
}

impl Subscription {
    pub fn new(
        hub: ChannelHub,
        device: Device,
        number: u64,
        channels: Arc<HashSet<ChannelName>>,
        stop: CancellationToken,
        rings: broadcast::Receiver<Ring>,
    ) -> Self {
        Self {
            hub,
            device,
            number,
            channels,
            stop,
            rings,
        }
    }
}

impl Drop for Subscription {
    fn drop(&mut self) {
        self.hub.close(self.device, self.number);
    }
}
