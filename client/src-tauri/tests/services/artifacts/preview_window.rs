// A window needs the app, so the rule is read in the source.
const SOURCE: &str = include_str!("../../../src/services/artifacts/preview_window.rs");

#[test]
fn no_picture_is_taken_while_the_app_is_minimized() {
    assert!(SOURCE.contains("!window.is_minimized().unwrap_or(true)"));
}

#[test]
fn the_windows_of_an_ending_app_close_their_webviews_first() {
    assert!(SOURCE.contains("PreviewCapture::end(&window)"));
}
