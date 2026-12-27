use folium_lib::services::sync::Safety;

#[test]
fn nineteen_deletions_pass_and_twenty_stop() {
    assert!(!Safety::stops(19, 1000, 20));
    assert!(Safety::stops(20, 1000, 20));
}

#[test]
fn five_of_twenty_files_stop_and_five_of_twenty_one_pass() {
    assert!(Safety::stops(5, 20, 20));
    assert!(!Safety::stops(5, 21, 20));
    assert!(!Safety::stops(4, 4, 20));
}

#[test]
fn the_repo_setting_changes_the_number_and_nothing_deleted_never_stops() {
    assert!(Safety::stops(3, 1000, 3));
    assert!(!Safety::stops(30, 1000, 40));
    assert!(!Safety::stops(0, 0, 0));
}
