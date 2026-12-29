use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize};

// What the pretend renderer was asked to do, and how it behaves.
#[derive(Default)]
pub struct Camera {
    pub taken: AtomicUsize,
    pub open: AtomicUsize,
    pub most: AtomicUsize,
    pub away: AtomicBool,
    pub broken: AtomicBool,
    pub lost: AtomicBool,
    pub hung: AtomicBool,
    // A page whose address holds this text fails. Empty for none.
    pub breaks: Mutex<String>,
    // The addresses, in the order in which the pictures were made.
    pub order: Mutex<Vec<String>>,
    // A file that is written again while its picture is taken.
    pub rewrites: Mutex<Option<std::path::PathBuf>>,
}
