use std::net::IpAddr;
use std::sync::{Mutex, OnceLock};

use tokio_util::sync::CancellationToken;

use super::Connections;

// What the copies of one link share. The place is given back when it is dropped.
pub struct Held {
    pub connections: Connections,
    pub address: Option<IpAddr>,
    pub person: OnceLock<i64>,
    // Two requests of one connection do not sign in at once.
    pub signing_in: Mutex<()>,
    pub closed: CancellationToken,
}

impl Held {
    pub fn new(connections: Connections, address: Option<IpAddr>) -> Self {
        Self {
            connections,
            address,
            person: OnceLock::new(),
            signing_in: Mutex::new(()),
            closed: CancellationToken::new(),
        }
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        self.connections
            .end(self.address, self.person.get().copied());
    }
}
