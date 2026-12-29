use std::collections::HashMap;
use std::net::IpAddr;

// The open connections.
#[derive(Default)]
pub struct Counts {
    pub all: usize,
    pub by_address: HashMap<IpAddr, usize>,
    pub by_person: HashMap<i64, usize>,
}
