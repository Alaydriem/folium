use std::future::Future;
use std::time::Duration;

use tokio::sync::mpsc::Receiver;
use tokio::time::{Instant, sleep_until};
use tokio_util::sync::CancellationToken;

use super::Trigger;

// When the next sync of one repo is due. The time is given to each call, so no call reads a clock.
pub struct Schedule {
    idle: Duration,
    period: Duration,
    periodic: Instant,
    changed: Option<Instant>,
    forced: Option<Instant>,
    retry: Option<Instant>,
}

impl Schedule {
    pub const PERIOD: Duration = Duration::from_secs(5 * 60);

    // A sync is due at once: the one at start.
    pub fn new(now: Instant, idle: Duration, period: Duration) -> Self {
        Self {
            idle,
            period,
            periodic: now,
            changed: None,
            forced: None,
            retry: None,
        }
    }

    pub fn trigger(&mut self, now: Instant, trigger: Trigger) {
        match trigger {
            Trigger::Changed => self.changed = Some(now + self.idle),
            Trigger::Now => self.forced = Some(now),
            Trigger::Idle(idle) => self.idle = idle,
        }
    }

    pub fn due(&self) -> Instant {
        [self.changed, self.forced, self.retry]
            .into_iter()
            .flatten()
            .fold(self.periodic, Instant::min)
    }

    // A sync starts: it covers everything that was asked for until now.
    pub fn started(&mut self) {
        self.changed = None;
        self.forced = None;
        self.retry = None;
    }

    // `retry` asks for one more sync sooner than the period.
    pub fn finished(&mut self, now: Instant, retry: Option<Duration>) {
        self.periodic = now + self.period;
        self.retry = retry.map(|wait| now + wait);
    }

    // Runs one sync at a time until the token is cancelled. A trigger that arrives during a sync
    // waits in the channel, so it starts another sync after this one.
    pub async fn drive<F, R>(
        mut self,
        mut triggers: Receiver<Trigger>,
        cancel: CancellationToken,
        mut sync: F,
    ) where
        F: FnMut() -> R,
        R: Future<Output = Option<Duration>>,
    {
        loop {
            tokio::select! {
                biased;
                () = cancel.cancelled() => break,
                trigger = triggers.recv() => match trigger {
                    Some(trigger) => self.trigger(Instant::now(), trigger),
                    None => break,
                },
                () = sleep_until(self.due()) => {
                    self.started();
                    let retry = sync().await;
                    self.finished(Instant::now(), retry);
                }
            }
        }
    }
}
