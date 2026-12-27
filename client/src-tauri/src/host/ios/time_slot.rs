use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use block2::RcBlock;
use common::structs::sync::backend::StopFlag;
use objc2::MainThreadMarker;
use objc2_foundation::NSString;
use objc2_ui_kit::{UIApplication, UIBackgroundTaskIdentifier, UIBackgroundTaskInvalid};
use parking_lot::Mutex;
use tauri_plugin_curia::curia;

use super::MainThread;

// Time that iOS gives for one sync. An app that does not end it is stopped by iOS.
pub(crate) struct TimeSlot {
    stop: StopFlag,
    given: Mutex<Option<UIBackgroundTaskIdentifier>>,
    over: AtomicBool,
}

impl TimeSlot {
    pub(crate) fn new_shared(stop: StopFlag) -> Arc<Self> {
        Arc::new(Self {
            stop,
            given: Mutex::new(None),
            over: AtomicBool::new(false),
        })
    }

    pub(crate) fn begin(self: &Arc<Self>, main: MainThreadMarker) {
        if self.over.load(Ordering::SeqCst) {
            return;
        }
        let slot = self.clone();
        let expired: RcBlock<dyn Fn()> = RcBlock::new(move || {
            slot.stop.stop();
            let slot = slot.clone();
            MainThread::run(move |main| slot.end(main));
        });
        let given = UIApplication::sharedApplication(main)
            .beginBackgroundTaskWithName_expirationHandler(
                Some(&NSString::from_str("sync")),
                Some(&expired),
            );
        // SAFETY: a constant of UIKit.
        if given == unsafe { UIBackgroundTaskInvalid } {
            curia::warn!("iOS gave no time for the sync");
            self.stop.stop();
            return;
        }
        *self.given.lock() = Some(given);
        if self.over.load(Ordering::SeqCst) {
            self.end(main);
        }
    }

    // The second call does nothing.
    pub(crate) fn end(&self, main: MainThreadMarker) {
        self.over.store(true, Ordering::SeqCst);
        let given = self.given.lock().take();
        if let Some(given) = given {
            UIApplication::sharedApplication(main).endBackgroundTask(given);
        }
    }
}
