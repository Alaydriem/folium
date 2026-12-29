use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use folium_lib::services::sync::{Looked, Schedule, Trigger};
use tokio::sync::mpsc;
use tokio::time::Instant;
use tokio_util::sync::CancellationToken;

struct Clock {
    start: Instant,
}

impl Clock {
    const IDLE: Duration = Duration::from_secs(30);

    fn new() -> Self {
        Self {
            start: Instant::now(),
        }
    }

    fn at(&self, seconds: u64) -> Instant {
        self.start + Duration::from_secs(seconds)
    }

    // A schedule that has done the sync at start.
    fn started(&self) -> Schedule {
        let mut schedule = Schedule::new(self.start, Self::IDLE, Schedule::PERIOD);
        schedule.started();
        schedule.finished(self.start, None);
        schedule
    }
}

#[test]
fn a_sync_is_due_at_start_and_then_each_five_minutes() {
    let clock = Clock::new();
    let schedule = Schedule::new(clock.start, Clock::IDLE, Schedule::PERIOD);
    assert_eq!(schedule.due(), clock.start);

    let mut schedule = clock.started();
    assert_eq!(schedule.due(), clock.at(300));

    schedule.started();
    schedule.finished(clock.at(300), None);
    assert_eq!(schedule.due(), clock.at(600));
}

#[test]
fn a_sync_is_due_thirty_seconds_after_the_last_change() {
    let clock = Clock::new();
    let mut schedule = clock.started();

    schedule.trigger(clock.at(10), Trigger::Changed);
    assert_eq!(schedule.due(), clock.at(40));

    schedule.trigger(clock.at(25), Trigger::Changed);
    assert_eq!(schedule.due(), clock.at(55));

    schedule.started();
    schedule.finished(clock.at(55), None);
    assert_eq!(schedule.due(), clock.at(355));
}

#[test]
fn a_return_to_the_app_and_sync_now_are_due_at_once() {
    let clock = Clock::new();
    let mut schedule = clock.started();
    schedule.trigger(clock.at(5), Trigger::Changed);

    schedule.trigger(clock.at(7), Trigger::Now);

    assert_eq!(schedule.due(), clock.at(7));
}

#[test]
fn the_quiet_time_of_the_repo_counts_and_a_retry_comes_sooner() {
    let clock = Clock::new();
    let mut schedule = clock.started();
    schedule.trigger(clock.at(1), Trigger::Idle(Duration::from_secs(90)));
    schedule.trigger(clock.at(1), Trigger::Typed);
    assert_eq!(schedule.due(), clock.at(91));

    schedule.started();
    schedule.finished(clock.at(91), Some(Duration::from_secs(10)));
    assert_eq!(schedule.due(), clock.at(101));
}

#[tokio::test]
async fn one_sync_runs_at_a_time_and_a_change_during_it_starts_another() {
    let (send, receive) = mpsc::channel(16);
    let cancel = CancellationToken::new();
    let runs = Arc::new(AtomicU32::new(0));
    let running = Arc::new(AtomicU32::new(0));
    let schedule = Schedule::new(Instant::now(), Duration::from_millis(30), Schedule::PERIOD);

    let (count, inside) = (runs.clone(), running.clone());
    let during = send.clone();
    let sync = move || {
        let (count, inside, during) = (count.clone(), inside.clone(), during.clone());
        async move {
            assert_eq!(inside.fetch_add(1, Ordering::SeqCst), 0);
            if count.fetch_add(1, Ordering::SeqCst) == 0 {
                during.send(Trigger::Typed).await.unwrap();
                during.send(Trigger::Typed).await.unwrap();
            }
            tokio::time::sleep(Duration::from_millis(60)).await;
            inside.fetch_sub(1, Ordering::SeqCst);
            (None, false)
        }
    };
    let look = || async { Looked::Same };
    let driven = tokio::spawn(schedule.drive(receive, cancel.clone(), sync, || None, look));
    tokio::time::sleep(Duration::from_millis(400)).await;
    cancel.cancel();
    driven.await.unwrap();

    assert_eq!(runs.load(Ordering::SeqCst), 2);
}
