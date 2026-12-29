use std::collections::{HashMap, HashSet};

use tokio::time::Instant;

use super::{Allowance, ChannelName, Listener, Window};
use crate::{Device, Limits};

// What the server knows of the channels. All of it is gone after a restart.
#[derive(Default)]
pub struct HubState {
    // By device.
    pub listeners: HashMap<i64, Listener>,
    // By person: channels that a closed stream listened to, and until when they count.
    held: HashMap<i64, HashMap<ChannelName, Instant>>,
    swept: Option<Instant>,
    pub windows: HashMap<ChannelName, Window>,
    // By person.
    pub allowances: HashMap<i64, Allowance>,
    pub streams: u64,
}

impl HubState {
    // Whether the person stays within the limit with these channels too.
    pub fn has_room(&mut self, person: i64, wanted: &HashSet<ChannelName>) -> bool {
        let now = Instant::now();
        self.sweep(now);
        let mut used: HashSet<&ChannelName> = wanted.iter().collect();
        if let Some(held) = self.held.get_mut(&person) {
            held.retain(|_, until| *until > now);
            used.extend(held.keys());
        }
        for listener in self.listeners.values().filter(|l| l.person == person) {
            used.extend(listener.channels.iter());
        }
        used.len() <= Limits::CHANNELS
    }

    // Lets go of what no person holds any more, now and then, for those who are away.
    fn sweep(&mut self, now: Instant) {
        if self.swept.is_some_and(|at| now - at < Limits::CHANNEL_HOLD) {
            return;
        }
        self.swept = Some(now);
        self.held.retain(|_, channels| {
            channels.retain(|_, until| *until > now);
            !channels.is_empty()
        });
    }

    // Ends the stream of a device. Its channels count a little longer.
    pub fn release(&mut self, device: i64) {
        let Some(listener) = self.listeners.remove(&device) else {
            return;
        };
        listener.stop.cancel();
        let until = Instant::now() + Limits::CHANNEL_HOLD;
        let held = self.held.entry(listener.person).or_default();
        for channel in listener.channels.iter() {
            held.insert(channel.clone(), until);
        }
    }

    pub fn listens(&self, device: Device, channel: &ChannelName) -> bool {
        self.listeners
            .get(&device.id)
            .is_some_and(|listener| listener.channels.contains(channel))
    }
}
