use std::net::IpAddr;
use std::sync::{Arc, PoisonError};

use super::{Connections, Held};

// One open connection. Its place is free again when the last copy is dropped.
#[derive(Clone)]
pub struct Link {
    held: Arc<Held>,
}

impl Link {
    pub fn new(connections: Connections, address: Option<IpAddr>) -> Self {
        Self {
            held: Arc::new(Held::new(connections, address)),
        }
    }

    // A request on this connection showed the key of this person.
    pub fn sign_in(&self, person: i64) -> bool {
        let _one = self
            .held
            .signing_in
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if self.held.person.get().is_some() {
            return true;
        }
        let room = self.held.connections.sign_in(self.held.address, person);
        if room {
            let _ = self.held.person.set(person);
        }
        room
    }

    // Closes the socket, whatever is still waiting to be sent.
    pub fn close(&self) {
        self.held.closed.cancel();
    }

    pub async fn closed(&self) {
        self.held.closed.cancelled().await;
    }
}
