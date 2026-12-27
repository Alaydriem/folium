use std::time::{Duration, Instant};

use common::structs::sync::backend::CloneStep;
use common::structs::{AppEvent, ClonePhase, CloneProgress};
use folium_lib::events::EventBus;
use folium_lib::services::repos::CloneMeter;
use tokio::sync::broadcast::Receiver;

struct Heard;

impl Heard {
    fn step(phase: ClonePhase, done: u32) -> CloneStep {
        CloneStep {
            phase,
            done,
            total: 1000,
            bytes: u64::from(done),
        }
    }

    fn all(events: &mut Receiver<AppEvent>) -> Vec<CloneProgress> {
        std::iter::from_fn(|| events.try_recv().ok())
            .map(|event| match event {
                AppEvent::CloneProgress(progress) => progress,
                other => panic!("{other:?}"),
            })
            .collect()
    }
}

#[test]
fn a_fast_clone_sends_few_events_and_the_last_of_each_phase() {
    let bus = EventBus::new();
    let mut events = bus.subscribe();
    let meter = CloneMeter::new(bus, "c".to_string(), "Notes".to_string());

    for phase in [ClonePhase::Receiving, ClonePhase::Writing] {
        for done in 1..=1000 {
            meter.report(Heard::step(phase, done));
        }
    }
    meter.finish();

    let heard = Heard::all(&mut events);
    assert!(heard.len() <= 6, "{}", heard.len());
    for phase in [ClonePhase::Receiving, ClonePhase::Writing] {
        let last = heard.iter().rfind(|p| p.phase == phase).unwrap();
        assert_eq!(last.done, 1000, "{phase:?}");
    }
    assert!(heard.iter().all(|p| p.clone_id == "c" && p.name == "Notes"));
}

#[test]
fn a_slow_clone_sends_about_ten_events_in_a_second() {
    let bus = EventBus::new();
    let mut events = bus.subscribe();
    let meter = CloneMeter::new(bus, "c".to_string(), "Notes".to_string());

    let started = Instant::now();
    let mut done = 0;
    while started.elapsed() < Duration::from_secs(1) {
        done += 1;
        meter.report(Heard::step(ClonePhase::Receiving, done));
        std::thread::sleep(Duration::from_millis(2));
    }

    let count = Heard::all(&mut events).len();
    assert!((5..=12).contains(&count), "{count}");
}

#[test]
fn a_phase_never_goes_back() {
    let bus = EventBus::new();
    let mut events = bus.subscribe();
    let meter = CloneMeter::new(bus, "c".to_string(), "Notes".to_string());

    meter.report(Heard::step(ClonePhase::Unpacking, 1));
    meter.report(Heard::step(ClonePhase::Receiving, 1000));
    meter.finish();

    let heard = Heard::all(&mut events);
    assert_eq!(heard.len(), 1);
    assert_eq!(heard[0].phase, ClonePhase::Unpacking);
}
