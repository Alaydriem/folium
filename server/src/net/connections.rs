use std::net::IpAddr;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use super::{Bounds, Counts, Link};

// Says which connection has a place.
#[derive(Clone)]
pub struct Connections {
    counts: Arc<Mutex<Counts>>,
    bounds: Bounds,
    behind_proxy: bool,
}

impl Connections {
    pub fn new(bounds: Bounds, behind_proxy: bool) -> Self {
        Self {
            counts: Arc::default(),
            bounds,
            behind_proxy,
        }
    }

    // None when there is no place. The address is that of the network of the caller.
    pub fn admit(&self, address: IpAddr) -> Option<Link> {
        let mut counts = self.counts();
        if counts.all >= self.bounds.connections {
            return None;
        }
        // Behind a proxy, all connections come from the proxy.
        let counted = (!self.behind_proxy).then_some(address);
        if let Some(address) = counted {
            let open = counts.by_address.get(&address).copied().unwrap_or(0);
            if open >= self.bounds.unknown_per_address {
                return None;
            }
            counts.by_address.insert(address, open + 1);
        }
        counts.all += 1;
        Some(Link::new(self.clone(), counted))
    }

    // A connection showed the key of a person. False when that person has enough.
    pub fn sign_in(&self, address: Option<IpAddr>, person: i64) -> bool {
        // A proxy sends the requests of many persons over one connection.
        if self.behind_proxy {
            return true;
        }
        let mut counts = self.counts();
        let open = counts.by_person.get(&person).copied().unwrap_or(0);
        if open >= self.bounds.per_person {
            return false;
        }
        counts.by_person.insert(person, open + 1);
        Self::forget_address(&mut counts, address);
        true
    }

    pub fn end(&self, address: Option<IpAddr>, person: Option<i64>) {
        let mut counts = self.counts();
        counts.all -= 1;
        match person {
            Some(person) if !self.behind_proxy => {
                if let Some(open) = counts.by_person.get_mut(&person) {
                    *open -= 1;
                    if *open == 0 {
                        counts.by_person.remove(&person);
                    }
                }
            }
            _ => Self::forget_address(&mut counts, address),
        }
    }

    fn forget_address(counts: &mut Counts, address: Option<IpAddr>) {
        let Some(address) = address else {
            return;
        };
        if let Some(open) = counts.by_address.get_mut(&address) {
            *open -= 1;
            if *open == 0 {
                counts.by_address.remove(&address);
            }
        }
    }

    fn counts(&self) -> MutexGuard<'_, Counts> {
        self.counts.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
