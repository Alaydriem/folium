use std::sync::Arc;
use std::time::Duration;

use common::structs::sync::backend::StopFlag;
use common::traits::SyncHost;
use parking_lot::Mutex;
use tokio::sync::Notify;
use tokio::time::Instant;

use super::leave_state::LeaveState;
use super::notice_keeper::NoticeKeeper;
use super::sync_context::SyncContext;
use super::unsent_store::UnsentStore;
use super::waiting_run::WaitingRun;

// Sends what waits when the app leaves the screen, in the time that the system gives for it.
pub(crate) struct LeaveRun {
    context: Arc<SyncContext>,
    state: Mutex<LeaveState>,
    wake: Notify,
}

impl LeaveRun {
    // The page saves its open text at the same moment, before or after the word of the system.
    const QUIET: Duration = Duration::from_millis(500);
    const LONGEST: Duration = Duration::from_secs(2);
    // How often a wait looks for a stop.
    const LOOK: Duration = Duration::from_millis(50);

    pub fn new(context: Arc<SyncContext>) -> Self {
        Self {
            context,
            state: Mutex::new(LeaveState::default()),
            wake: Notify::new(),
        }
    }

    // The window opens. The word of a leave that came before this stays.
    pub fn opened(&self) {
        let _state = self.state.lock();
        if *self.context.on_screen.lock().get_or_insert(true) {
            NoticeKeeper::new(&self.context).came_back();
            self.each_repo(UnsentStore::fresh_start);
        }
    }

    // Asks the system for a retry and for time before it returns, because the process can end
    // at any moment after it.
    pub fn leave(&self) {
        let mut state = self.state.lock();
        *self.context.on_screen.lock() = Some(false);
        state.leaves += 1;
        if self.context.unsent.any_to_send() {
            self.ask(&mut state);
        }
        NoticeKeeper::new(&self.context).left();
    }

    // Whether something is being sent in time that the system gave.
    pub fn sending(&self) -> bool {
        let state = self.state.lock();
        state.time.as_ref().is_some_and(|stop| !stop.is_stopped())
    }

    // A sync that runs goes on.
    pub fn came_back(&self) {
        let _state = self.state.lock();
        *self.context.on_screen.lock() = Some(true);
        NoticeKeeper::new(&self.context).came_back();
        self.each_repo(UnsentStore::end_hold);
    }

    // Only for a person who is there. A start by the system gives no new tries.
    fn each_repo(&self, change: fn(&UnsentStore, &str)) {
        for repo in self.context.repos.stored().unwrap_or_default() {
            change(&self.context.unsent, &repo.id);
        }
    }

    fn has_left(&self) -> bool {
        *self.context.on_screen.lock() == Some(false)
    }

    // Called after the change got its mark.
    pub fn changed(&self) {
        let mut state = self.state.lock();
        state.saves += 1;
        state.last_save = Some(Instant::now());
        if self.has_left() {
            if self.context.unsent.any_to_send() {
                self.ask(&mut state);
            }
            NoticeKeeper::new(&self.context).left();
        }
    }

    // Runs until the app ends. One round at a time.
    pub async fn drive(self: Arc<Self>) {
        loop {
            tokio::select! {
                () = self.context.shutdown.cancelled() => break,
                () = self.wake.notified() => {}
            }
            let time = self.state.lock().time.clone();
            if let Some(stop) = time {
                self.send(&stop).await;
            }
        }
        if self.state.lock().time.take().is_some() {
            self.context.host.end_time();
        }
    }

    fn ask(&self, state: &mut LeaveState) {
        // Nothing may be sent, so no time and no retry is asked of the system.
        if self.context.paused() {
            return;
        }
        self.context.host.queue_retry();
        if state.time.is_none() {
            let stop = StopFlag::new();
            self.context.host.begin_time(stop.clone());
            state.time = Some(stop);
            state.asked_for = state.leaves;
            self.wake.notify_one();
        }
    }

    async fn send(&self, stop: &StopFlag) {
        loop {
            self.quiet(stop).await;
            let seen = self.state.lock().saves;
            WaitingRun::new(self.context.clone(), stop.clone())
                .run()
                .await;
            let mut state = self.state.lock();
            let more = state.saves != seen
                && self.has_left()
                && !stop.is_stopped()
                && !self.context.stopping()
                && self.context.unsent.any_to_send();
            if !more {
                state.time = None;
                self.context.host.end_time();
                // The app left again in the meantime, and this time was already used up.
                if state.leaves != state.asked_for
                    && self.has_left()
                    && !self.context.stopping()
                    && self.context.unsent.any_to_send()
                {
                    self.ask(&mut state);
                }
                return;
            }
        }
    }

    async fn quiet(&self, stop: &StopFlag) {
        let begun = Instant::now();
        while !stop.is_stopped() && !self.context.stopping() {
            let last = self.state.lock().last_save;
            let last = last.map_or(begun, |save| save.max(begun));
            let until = (last + Self::QUIET).min(begun + Self::LONGEST);
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return;
            }
            tokio::time::sleep(left.min(Self::LOOK)).await;
        }
    }
}
