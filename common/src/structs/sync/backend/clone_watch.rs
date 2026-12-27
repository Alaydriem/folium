use std::fmt;
use std::sync::Arc;

use super::{CloneStep, StopFlag};

// How a caller follows one clone and ends it. The report is called from the thread of the
// transfer, so it must never block.
#[derive(Clone)]
pub struct CloneWatch {
    pub stop: StopFlag,
    report: Arc<dyn Fn(CloneStep) + Send + Sync>,
}

impl CloneWatch {
    pub fn new(stop: StopFlag, report: impl Fn(CloneStep) + Send + Sync + 'static) -> Self {
        Self {
            stop,
            report: Arc::new(report),
        }
    }

    // For a caller that follows nothing and ends nothing.
    pub fn silent() -> Self {
        Self::new(StopFlag::new(), |_| {})
    }

    pub fn report(&self, step: CloneStep) {
        (self.report)(step);
    }
}

impl fmt::Debug for CloneWatch {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CloneWatch").finish_non_exhaustive()
    }
}
