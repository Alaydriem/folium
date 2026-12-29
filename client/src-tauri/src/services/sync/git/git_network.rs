use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use common::errors::SyncError;
use common::structs::sync::backend::StopFlag;
use tauri_plugin_curia::curia;

use super::network_limits::NetworkLimits;
use super::network_watch::NetworkWatch;

// How often a waiting sync looks for a stop or a silent server.
const LOOK: Duration = Duration::from_millis(50);

static LIMITS: OnceLock<NetworkLimits> = OnceLock::new();
static STOPPED: AtomicBool = AtomicBool::new(false);

// The one place that bounds how long git waits for a server.
pub struct GitNetwork;

impl GitNetwork {
    // The first call of a process wins. It is made before the first transfer.
    pub fn install(limits: NetworkLimits) {
        Self::limits_or(limits);
    }

    // For shutdown: every transfer ends, and none starts again in this process.
    pub fn stop() {
        STOPPED.store(true, Ordering::SeqCst);
    }

    pub(crate) fn is_stopped() -> bool {
        STOPPED.load(Ordering::SeqCst)
    }

    pub(crate) fn limits() -> NetworkLimits {
        Self::limits_or(NetworkLimits::default())
    }

    // Runs a network call on a thread of its own. The libgit2 limits below do not reach the
    // HTTP client of Windows, so the caller also stops waiting by itself. A call that is left
    // behind ends at its next callback.
    // `stop` ends this one call.
    pub(crate) fn run<T: Send + 'static>(
        stop: &StopFlag,
        call: impl FnOnce(&NetworkWatch) -> Result<T, SyncError> + Send + 'static,
    ) -> Result<T, SyncError> {
        Self::run_within(stop, Duration::MAX, call)
    }

    // As `run`, and the whole call ends after `limit`, also when the server still talks.
    pub(crate) fn run_within<T: Send + 'static>(
        stop: &StopFlag,
        limit: Duration,
        call: impl FnOnce(&NetworkWatch) -> Result<T, SyncError> + Send + 'static,
    ) -> Result<T, SyncError> {
        if Self::is_stopped() || stop.is_stopped() {
            return Err(SyncError::Stopped);
        }
        let idle = Self::limits().idle;
        let begun = Instant::now();
        let watch = NetworkWatch::new(stop.clone());
        let theirs = watch.clone();
        let (send, receive) = mpsc::channel();
        std::thread::spawn(move || {
            let _ = send.send(call(&theirs));
        });
        loop {
            match receive.recv_timeout(LOOK) {
                // A call that ended while the app was stopping counts as stopped.
                Ok(_) if Self::is_stopped() => return Err(SyncError::Stopped),
                // What the stop cut off looks like a fault. What came to its end counts.
                Ok(Err(_)) if stop.is_stopped() => return Err(SyncError::Stopped),
                Ok(result) => return result,
                Err(RecvTimeoutError::Disconnected) => {
                    return Err(SyncError::Git("the network call failed".to_string()));
                }
                Err(RecvTimeoutError::Timeout) => {}
            }
            if Self::is_stopped() || stop.is_stopped() {
                watch.abandon();
                return Err(SyncError::Stopped);
            }
            if watch.silent_for() > idle || begun.elapsed() > limit {
                watch.abandon();
                curia::warn!("gave up on a silent server", {
                    duration_ms: watch.silent_for().as_millis() as u64
                });
                return Err(SyncError::Network("no answer in time".to_string()));
            }
        }
    }

    // These reach SSH and the socket transports of every system.
    fn limits_or(limits: NetworkLimits) -> NetworkLimits {
        *LIMITS.get_or_init(|| {
            let millis = |d: Duration| i32::try_from(d.as_millis()).unwrap_or(i32::MAX);
            // Written once, before any transfer of this process reads them.
            let set = unsafe {
                git2::opts::set_server_connect_timeout_in_milliseconds(millis(limits.connect))
                    .and_then(|()| {
                        git2::opts::set_server_timeout_in_milliseconds(millis(limits.idle))
                    })
            };
            if let Err(e) = set {
                curia::warn!("could not set the git network limits", { error: e.to_string() });
            }
            limits
        })
    }
}
