use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use tokio::sync::broadcast;
use tokio::time::{Instant, sleep_until};
use tokio_util::sync::CancellationToken;

use super::{ChannelName, HubState, Listener, Ring, Subscription, Window};
use crate::{Accounts, Device, Limits, Refusal};

// Passes on rings from the device that changed something to those that listen.
#[derive(Clone)]
pub struct ChannelHub {
    state: Arc<Mutex<HubState>>,
    rings: broadcast::Sender<Ring>,
    // A ring that waited goes out only if its person is still in.
    accounts: Accounts,
}

impl ChannelHub {
    // Rings that a stream may be behind before it is dropped.
    const BACKLOG: usize = 4096;

    pub fn new(accounts: Accounts) -> Self {
        Self {
            state: Arc::default(),
            rings: broadcast::Sender::new(Self::BACKLOG),
            accounts,
        }
    }

    // Takes the place of the stream that the device had before.
    pub fn listen(
        &self,
        device: Device,
        wanted: HashSet<ChannelName>,
    ) -> Result<Subscription, Refusal> {
        let mut state = self.state();
        if !state.has_room(device.person, &wanted) {
            return Err(Refusal::TooMany);
        }
        state.release(device.id);
        state.streams += 1;
        let number = state.streams;
        let channels = Arc::new(wanted);
        let stop = CancellationToken::new();
        state.listeners.insert(
            device.id,
            Listener {
                person: device.person,
                number,
                channels: channels.clone(),
                stop: stop.clone(),
            },
        );
        Ok(Subscription::new(
            self.clone(),
            device,
            number,
            channels,
            stop,
            self.rings.subscribe(),
        ))
    }

    // The stream with this number is over. A newer one of the device stays.
    pub fn close(&self, device: Device, number: u64) {
        let mut state = self.state();
        if state
            .listeners
            .get(&device.id)
            .is_some_and(|listener| listener.number == number)
        {
            state.release(device.id);
        }
    }

    // A person rings only so often in a minute. What is over that waits its turn,
    // one entry for each channel.
    pub fn ring(&self, device: Device, channel: ChannelName) -> Result<(), Refusal> {
        let mut state = self.state();
        if !state.listens(device, &channel) {
            return Err(Refusal::Forbidden);
        }
        // A ring of this device that waits for the channel says the same.
        if state
            .windows
            .get(&channel)
            .is_some_and(|window| window.held.contains_key(&device.id))
        {
            return Ok(());
        }
        let allowance = state.allowances.entry(device.person).or_default();
        if let Some((_, senders)) = allowance
            .waiting
            .iter_mut()
            .find(|(waiting, _)| *waiting == channel)
        {
            senders.insert(device.id, device.person);
            return Ok(());
        }
        let senders = HashMap::from([(device.id, device.person)]);
        if allowance.waiting.is_empty() && allowance.take(Instant::now()) {
            self.pass(&mut state, channel, senders);
            return Ok(());
        }
        if allowance.waiting.len() >= Limits::CHANNELS {
            return Err(Refusal::TooMany);
        }
        allowance.waiting.push_back((channel, senders));
        if !allowance.draining {
            allowance.draining = true;
            let end = allowance.free_at();
            tokio::spawn(self.clone().drain(device.person, end));
        }
        Ok(())
    }

    // The first ring of a minute goes out at once. All others become one at its end.
    fn pass(&self, state: &mut HubState, channel: ChannelName, senders: HashMap<i64, i64>) {
        if let Some(window) = state.windows.get_mut(&channel) {
            window.held.extend(senders);
            return;
        }
        state.windows.insert(channel.clone(), Window::default());
        self.send(channel.clone(), &senders);
        let end = Instant::now() + Limits::RING_GAP;
        tokio::spawn(self.clone().close_window(channel, end));
    }

    // Passes on the waiting rings of one person as room comes free.
    async fn drain(self, person: i64, mut end: Instant) {
        loop {
            sleep_until(end).await;
            let still_in = self.is_in(person);
            let mut state = self.state();
            loop {
                let Some(allowance) = state.allowances.get_mut(&person) else {
                    return;
                };
                if !still_in {
                    allowance.waiting.clear();
                }
                if allowance.waiting.is_empty() {
                    allowance.draining = false;
                    return;
                }
                if !allowance.take(Instant::now()) {
                    end = allowance.free_at();
                    break;
                }
                if let Some((channel, senders)) = allowance.waiting.pop_front() {
                    self.pass(&mut state, channel, senders);
                }
            }
        }
    }

    async fn close_window(self, channel: ChannelName, mut end: Instant) {
        loop {
            sleep_until(end).await;
            // The store is asked while the hub is free for others.
            let persons: HashSet<i64> = self
                .state()
                .windows
                .get(&channel)
                .map(|window| window.held.values().copied().collect())
                .unwrap_or_default();
            let gone: HashSet<i64> = persons
                .into_iter()
                .filter(|person| !self.is_in(*person))
                .collect();
            let mut state = self.state();
            let mut senders = state
                .windows
                .get_mut(&channel)
                .map(|window| std::mem::take(&mut window.held))
                .unwrap_or_default();
            senders.retain(|_, person| !gone.contains(person));
            if senders.is_empty() {
                state.windows.remove(&channel);
                return;
            }
            // The waiting ring starts a minute of its own.
            self.send(channel.clone(), &senders);
            end = Instant::now() + Limits::RING_GAP;
        }
    }

    // When the store cannot say, the ring goes out: it has no content.
    fn is_in(&self, person: i64) -> bool {
        self.accounts.has_person(person).unwrap_or(true)
    }

    // A device that rang alone does not hear it. With more senders all of them do.
    fn send(&self, channel: ChannelName, senders: &HashMap<i64, i64>) {
        let except = (senders.len() == 1)
            .then(|| senders.keys().next().copied())
            .flatten();
        // With no stream open there is nobody to tell.
        let _ = self.rings.send(Ring { channel, except });
    }

    fn state(&self) -> MutexGuard<'_, HubState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
