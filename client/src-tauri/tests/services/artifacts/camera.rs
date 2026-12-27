use std::sync::atomic::{AtomicBool, AtomicUsize};

// What the pretend renderer was asked to do, and how it behaves.
#[derive(Default)]
pub struct Camera {
    pub taken: AtomicUsize,
    pub open: AtomicUsize,
    pub most: AtomicUsize,
    pub away: AtomicBool,
    pub broken: AtomicBool,
    pub hung: AtomicBool,
}
