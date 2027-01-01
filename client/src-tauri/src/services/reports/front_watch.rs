use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use chrono::NaiveDate;
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use super::ReportService;

// Whether the window is in front, by which a day of use counts. Telling it never waits.
pub struct FrontWatch {
    front: watch::Sender<bool>,
}

impl FrontWatch {
    // How often the day is looked at again while the window stays in front.
    pub const AGAIN: Duration = Duration::from_secs(3600);

    pub fn new() -> Self {
        Self {
            front: watch::Sender::new(false),
        }
    }

    pub fn set(&self, front: bool) {
        self.front.send_replace(front);
    }

    // Looks at the day again now, for when a switch changed.
    pub fn look(&self) {
        self.front.send_modify(|_| {});
    }

    // Counts the days in front until the app ends.
    pub fn follow(
        &self,
        reports: Arc<ReportService>,
        again: Duration,
        today: impl Fn() -> NaiveDate + Send + 'static,
        shutdown: CancellationToken,
    ) -> impl Future<Output = ()> + Send + 'static {
        let mut front = self.front.subscribe();
        async move {
            let days = async move {
                loop {
                    let heard = if *front.borrow_and_update() {
                        reports.app_used(today());
                        tokio::select! {
                            heard = front.changed() => heard,
                            _ = tokio::time::sleep(again) => Ok(()),
                        }
                    } else {
                        front.changed().await
                    };
                    if heard.is_err() {
                        break;
                    }
                }
            };
            tokio::select! {
                _ = shutdown.cancelled() => {}
                _ = days => {}
            }
        }
    }
}

impl Default for FrontWatch {
    fn default() -> Self {
        Self::new()
    }
}
