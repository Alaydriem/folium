use std::time::Duration;

// How long a connection may take, and how many there may be.
#[derive(Debug, Clone, Copy)]
pub struct Bounds {
    // For the head of a request, and so for the silence between two requests too.
    pub head_wait: Duration,
    pub body_wait: Duration,
    // How long an answer may wait for a caller that does not read.
    pub write_wait: Duration,
    pub connections: usize,
    // Connections of one address that showed no key yet. Not counted behind a proxy.
    pub unknown_per_address: usize,
    // Connections with the keys of one person. Not counted behind a proxy.
    pub per_person: usize,
}

impl Default for Bounds {
    fn default() -> Self {
        Self {
            head_wait: Duration::from_secs(10),
            body_wait: Duration::from_secs(10),
            write_wait: Duration::from_secs(30),
            connections: 2048,
            unknown_per_address: 32,
            per_person: 32,
        }
    }
}
