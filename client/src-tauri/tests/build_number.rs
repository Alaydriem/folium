use folium_lib::BuildNumber;

#[test]
fn a_missing_or_empty_number_is_a_local_build() {
    for raw in [None, Some(""), Some("  ")] {
        assert_eq!(BuildNumber::new(raw).label(), "local", "{raw:?}");
    }
}

#[test]
fn a_number_from_ci_is_kept() {
    assert_eq!(BuildNumber::new(Some("537")).label(), "537");
}
