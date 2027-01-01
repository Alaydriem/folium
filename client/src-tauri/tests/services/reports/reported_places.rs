use chrono::NaiveDate;
use folium_lib::services::reports::ReportedPlaces;
use tempfile::TempDir;

struct Days {
    data: TempDir,
}

impl Days {
    fn new() -> Self {
        Self {
            data: tempfile::tempdir().unwrap(),
        }
    }

    // As after a new start of the app.
    fn places(&self) -> ReportedPlaces {
        ReportedPlaces::new(self.data.path().to_path_buf())
    }

    fn day(day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2027, 3, day).unwrap()
    }
}

#[test]
fn a_place_is_new_once_a_day_also_over_a_restart() {
    let days = Days::new();

    assert!(days.places().first_on("a.rs:1", Days::day(1)));
    assert!(!days.places().first_on("a.rs:1", Days::day(1)));
    assert!(days.places().first_on("a.rs:2", Days::day(1)));
    assert!(days.places().first_on("a.rs:1", Days::day(2)));
}

#[test]
fn a_day_with_very_many_places_stops_at_a_limit() {
    let days = Days::new();
    let places = days.places();

    let new = (0..101)
        .filter(|line| places.first_on(&format!("a.rs:{line}"), Days::day(1)))
        .count();

    assert_eq!(new, 100);
}
