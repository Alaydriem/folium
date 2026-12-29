use std::fmt;
use std::sync::Arc;

// How a caller follows one push. The report is called from the thread of the transfer, so it
// must never block.
#[derive(Clone)]
pub struct PushWatch {
    report: Arc<dyn Fn(u32, u32) + Send + Sync>,
}

impl PushWatch {
    pub fn new(report: impl Fn(u32, u32) + Send + Sync + 'static) -> Self {
        Self {
            report: Arc::new(report),
        }
    }

    // For a caller that follows nothing.
    pub fn silent() -> Self {
        Self::new(|_, _| {})
    }

    pub fn report(&self, done: u32, total: u32) {
        (self.report)(done, total);
    }
}

impl fmt::Debug for PushWatch {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PushWatch").finish_non_exhaustive()
    }
}
