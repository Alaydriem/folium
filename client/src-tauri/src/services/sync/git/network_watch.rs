use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use common::structs::sync::backend::StopFlag;
use git2::RemoteCallbacks;
use parking_lot::Mutex;

use super::git_network::GitNetwork;

// Notes when a transfer last heard from the server, and tells it when to end.
#[derive(Clone)]
pub(crate) struct NetworkWatch {
    heard: Arc<Mutex<Instant>>,
    abandoned: Arc<AtomicBool>,
    stop: StopFlag,
}

impl NetworkWatch {
    pub fn new(stop: StopFlag) -> Self {
        Self {
            heard: Arc::new(Mutex::new(Instant::now())),
            abandoned: Arc::new(AtomicBool::new(false)),
            stop,
        }
    }

    // False when the transfer must end.
    pub fn alive(&self) -> bool {
        *self.heard.lock() = Instant::now();
        !self.abandoned.load(Ordering::SeqCst)
            && !self.stop.is_stopped()
            && !GitNetwork::is_stopped()
    }

    pub fn abandon(&self) {
        self.abandoned.store(true, Ordering::SeqCst);
    }

    pub fn silent_for(&self) -> Duration {
        self.heard.lock().elapsed()
    }

    pub fn attach(&self, callbacks: &mut RemoteCallbacks<'_>) {
        let watch = self.clone();
        callbacks.transfer_progress(move |_| watch.alive());
        let watch = self.clone();
        callbacks.sideband_progress(move |_| watch.alive());
        // These two cannot end a push; they only show that it moves.
        let watch = self.clone();
        callbacks.push_transfer_progress(move |_, _, _| {
            watch.alive();
        });
        let watch = self.clone();
        callbacks.pack_progress(move |_, _, _| {
            watch.alive();
        });
        let watch = self.clone();
        callbacks.push_negotiation(move |_| match watch.alive() {
            true => Ok(()),
            false => Err(git2::Error::from_str("the sync was stopped")),
        });
    }
}
