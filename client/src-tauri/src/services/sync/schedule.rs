use std::future::Future;
use std::time::Duration;

use tokio::sync::mpsc::Receiver;
use tokio::time::{Instant, sleep_until};
use tokio_util::sync::CancellationToken;

use super::typing::Typing;
use super::{Look, Looked, Surface, Trigger};

// When the next sync of one repo is due. The time is given to each call, so no call reads a clock.
pub struct Schedule {
    idle: Duration,
    period: Duration,
    periodic: Instant,
    typing: Option<Typing>,
    changed: Option<Instant>,
    forced: Option<Instant>,
    retry: Option<Instant>,
    syncing: bool,
    // The light looks. None until the first sync ended.
    looked: Option<Instant>,
    failures: u32,
    slow: bool,
    // None while nobody has Folium before them.
    surface: Option<Surface>,
    // A look that does not wait for its period.
    asked: Option<Instant>,
    // A ring asked for one look at once.
    rung: Option<Instant>,
    // No look before this, because the server asked to wait.
    held: Option<Instant>,
    // The looks of all repos are counted from one moment, each at its own place in the period.
    since: Instant,
    share: f64,
}

impl Schedule {
    pub const PERIOD: Duration = Duration::from_secs(5 * 60);
    // The longest that typing with no rest waits for its sync.
    pub const TYPING_LIMIT: Duration = Duration::from_secs(30 * 60);
    // How long changes that are not typing rest before their sync.
    pub const QUIET: Duration = Duration::from_secs(30);
    const GOLDEN: f64 = 0.618_033_988_749_895;

    // A sync is due at once: the one at start.
    pub fn new(now: Instant, idle: Duration, period: Duration) -> Self {
        Self {
            idle,
            period,
            periodic: now,
            typing: None,
            changed: None,
            forced: None,
            retry: None,
            syncing: false,
            looked: None,
            failures: 0,
            slow: false,
            surface: Some(Surface::Open),
            asked: None,
            rung: None,
            held: None,
            since: now,
            share: 0.0,
        }
    }

    pub fn trigger(&mut self, now: Instant, trigger: Trigger) {
        match trigger {
            Trigger::Typed => self.typing = Some(Typing::save(self.typing, now)),
            Trigger::Changed => self.changed = Some(now + Self::QUIET),
            Trigger::Left => {
                if self.typing.is_some() || self.changed.is_some() {
                    self.forced = Some(now);
                }
            }
            // A sync now would make a version in the middle of a piece of writing, so the server
            // is only looked at. Not by a ring: that syncs a notebook that cannot be looked at.
            Trigger::Back if self.typing.is_some() => {
                self.asked = Some(now);
                self.failures = 0;
            }
            Trigger::Now | Trigger::Back => {
                self.forced = Some(now);
                self.failures = 0;
            }
            Trigger::Idle(idle) => self.idle = idle,
            Trigger::Slow(slow) => self.set_slow(slow),
            Trigger::Ring => self.rung = Some(now),
            Trigger::Surface => {}
        }
    }

    // While typing waits, the run of each period waits too: it would make a version in the
    // middle of a piece of writing. The looks still read the server.
    pub fn due(&self) -> Instant {
        let typed = self.typing.map(|typing| typing.due(self.idle));
        let asked = [self.changed, self.forced, self.retry]
            .into_iter()
            .flatten();
        match typed {
            Some(typed) => asked.fold(typed, Instant::min),
            None => asked.fold(self.periodic, Instant::min),
        }
    }

    // Where the looks of this repo lie in the period: `since` is the same for all repos, and
    // each has another `place`. The golden ratio keeps any number of places far apart.
    pub fn spread(&mut self, since: Instant, place: u32) {
        self.since = since;
        self.share = (f64::from(place) * Self::GOLDEN).fract();
    }

    // Makes the light looks slow or usual. The full syncs stay.
    pub fn set_slow(&mut self, slow: bool) {
        self.slow = slow;
    }

    pub fn surface(&mut self, now: Instant, surface: Option<Surface>) {
        if self.surface.is_none() && surface == Some(Surface::Phone) {
            self.asked = Some(now);
        }
        self.surface = surface;
    }

    // When the next light look is due, or None while there is none.
    pub fn look_due(&self) -> Option<Instant> {
        if let Some(rung) = self.rung
            && !self.syncing
            && self.surface.is_some()
        {
            return Some(self.held.map_or(rung, |held| rung.max(held)));
        }
        let surface = self.surface.filter(|_| !self.syncing)?;
        let looked = self.looked?;
        // A look that was asked for at once still waits as long as the server asked.
        let asked = self
            .asked
            .map(|at| self.held.map_or(at, |held| at.max(held)));
        Some(asked.unwrap_or_else(|| self.next_look(looked, surface)))
    }

    // The first place of this repo after the wait that the failures ask for. With no failure
    // that is at most one period after the last look.
    fn next_look(&self, looked: Instant, surface: Surface) -> Instant {
        let usual = Look::period_at(surface, self.slow, 0);
        let mut after = looked + (Look::period_at(surface, self.slow, self.failures) - usual);
        if let Some(held) = self.held {
            after = after.max(held - Duration::from_millis(1));
        }
        let shift = usual.mul_f64(self.share);
        // One period is added and taken off again, so that nothing goes below zero.
        let passed = (after.saturating_duration_since(self.since) + usual).saturating_sub(shift);
        let places = passed.as_nanos() / usual.as_nanos();
        self.since + shift + usual * u32::try_from(places).unwrap_or(u32::MAX)
    }

    pub fn looked(&mut self, now: Instant, found: Looked) {
        self.looked = Some(now);
        self.asked = None;
        let rung = self.rung.take().is_some();
        match found {
            Looked::New => {
                self.failures = 0;
                // A phone that left the screen during the look starts nothing.
                if self.surface.is_some() {
                    self.forced = Some(now);
                }
            }
            Looked::Same => self.failures = 0,
            Looked::Failed => self.failures = self.failures.saturating_add(1),
            Looked::HeldBack => self.held = Some(now + Look::LONGEST),
            // A repo that cannot be looked at, as one over SSH, syncs when its ring comes.
            Looked::Skipped => {
                if rung && self.surface.is_some() {
                    self.forced = Some(now);
                }
            }
        }
    }

    // A sync reached the server, so the looks that failed before say nothing any more.
    pub fn reached_server(&mut self) {
        self.failures = 0;
    }

    // A sync starts: it covers everything that was asked for until now.
    pub fn started(&mut self) {
        self.typing = None;
        self.changed = None;
        self.forced = None;
        self.retry = None;
        self.rung = None;
        self.syncing = true;
    }

    // `retry` asks for one more sync sooner than the period.
    pub fn finished(&mut self, now: Instant, retry: Option<Duration>) {
        self.periodic = now + self.period;
        self.retry = retry.map(|wait| now + wait);
        self.syncing = false;
        // A sync reads the server as a look does. After failed looks the next one keeps its time,
        // or a long wait would never come to its end.
        if self.failures == 0 || self.looked.is_none() {
            self.looked = Some(now);
            self.asked = None;
        }
    }

    // Runs one sync at a time until the token is cancelled. A trigger that arrives during a sync
    // waits in the channel, so it starts another sync after this one.
    // Between two syncs it looks at the server. A trigger does not wait for a look, and a sync
    // that starts drops the one that runs.
    pub async fn drive<F, R, S, L, Q>(
        mut self,
        mut triggers: Receiver<Trigger>,
        cancel: CancellationToken,
        mut sync: F,
        surface: S,
        mut look: L,
    ) where
        F: FnMut() -> R,
        R: Future<Output = (Option<Duration>, bool)>,
        S: Fn() -> Option<Surface>,
        L: FnMut() -> Q,
        Q: Future<Output = Looked>,
    {
        let mut looking = None;
        loop {
            self.surface(Instant::now(), surface());
            let look_due = self.look_due().filter(|_| looking.is_none());
            tokio::select! {
                biased;
                () = cancel.cancelled() => break,
                trigger = triggers.recv() => match trigger {
                    Some(trigger) => {
                        self.trigger(Instant::now(), trigger);
                        // A look that runs may have read the server before the ring.
                        if trigger == Trigger::Ring {
                            looking = None;
                        }
                    }
                    None => break,
                },
                () = sleep_until(self.due()) => {
                    looking = None;
                    self.started();
                    let (retry, reached) = sync().await;
                    if reached {
                        self.reached_server();
                    }
                    self.finished(Instant::now(), retry);
                }
                found = async { looking.as_mut().expect("a look").await }, if looking.is_some() => {
                    looking = None;
                    self.surface(Instant::now(), surface());
                    self.looked(Instant::now(), found);
                }
                () = sleep_until(look_due.unwrap_or_else(Instant::now)), if look_due.is_some() => {
                    // The window may be hidden, or gone from the screen, since the wait began.
                    self.surface(Instant::now(), surface());
                    if self.look_due().is_some_and(|due| due <= Instant::now()) {
                        looking = Some(Box::pin(look()));
                    }
                }
            }
        }
    }
}
