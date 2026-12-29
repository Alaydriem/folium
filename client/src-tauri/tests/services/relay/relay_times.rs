use std::time::Duration;

use folium_lib::services::relay::RelayTimes;

#[test]
fn the_waits_double_from_five_seconds_to_ten_minutes() {
    let times = RelayTimes::default();
    let waits: Vec<u64> = (0..10).map(|n| times.wait(n).as_secs()).collect();
    assert_eq!(waits, [5, 10, 20, 40, 80, 160, 320, 600, 600, 600]);
    assert_eq!(times.wait(u32::MAX), times.longest_wait);
    // A connection with no sign of life for this long is over.
    assert_eq!(times.silence, Duration::from_secs(90));
}
