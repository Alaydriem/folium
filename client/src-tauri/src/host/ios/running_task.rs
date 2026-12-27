use std::sync::Arc;

use block2::RcBlock;
use common::structs::sync::backend::StopFlag;
use objc2::rc::Retained;
use objc2_background_tasks::BGTask;
use parking_lot::Mutex;

use super::RetryTask;

// A retry that iOS runs now. iOS must hear one time that it ended.
pub(crate) struct RunningTask {
    task: Mutex<Option<Retained<BGTask>>>,
    stop: StopFlag,
}

// SAFETY: iOS lets any thread end a task, and the lock gives the task to one thread only.
unsafe impl Send for RunningTask {}
// SAFETY: as above.
unsafe impl Sync for RunningTask {}

impl RunningTask {
    pub(crate) fn new_shared(task: Retained<BGTask>) -> Arc<Self> {
        let running = Arc::new(Self {
            task: Mutex::new(Some(task.clone())),
            stop: StopFlag::new(),
        });
        let expiring = running.clone();
        let expired: RcBlock<dyn Fn()> = RcBlock::new(move || {
            expiring.stop.stop();
            expiring.finish(true);
        });
        // SAFETY: the block owns all that it uses. `finish` drops the task, which ends the circle
        // between the task and its block.
        unsafe { task.setExpirationHandler(Some(&expired)) };
        running
    }

    pub(crate) fn stop(&self) -> StopFlag {
        self.stop.clone()
    }

    // The second call does nothing.
    pub(crate) fn finish(&self, again: bool) {
        let task = self.task.lock().take();
        if let Some(task) = task {
            if again {
                RetryTask::submit();
            }
            // SAFETY: the task is alive, and this is its only end.
            unsafe { task.setTaskCompletedWithSuccess(!again) };
        }
    }
}
