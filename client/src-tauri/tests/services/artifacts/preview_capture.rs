// The preview window needs a real webview, so these rules are read in the source.
const SOURCE: &str = include_str!("../../../src/services/artifacts/preview_capture.rs");

#[test]
fn the_window_stays_on_its_page_and_opens_and_saves_nothing() {
    for rule in [
        ".on_navigation(move |to| *to == wanted || *to == blank)",
        ".on_new_window(|_, _| NewWindowResponse::Deny)",
        ".on_download(|_, _| false)",
    ] {
        assert!(SOURCE.contains(rule), "{rule}");
    }
}

#[test]
fn the_window_is_never_shown_never_takes_focus_and_has_no_sound() {
    for rule in [
        ".visible(false)",
        ".focused(false)",
        ".focusable(false)",
        "core.SetIsMuted(true)",
    ] {
        assert!(SOURCE.contains(rule), "{rule}");
    }
    // Muted before the page is there.
    let muted = SOURCE.find("self.prepare().await?").expect("prepare");
    let loaded = SOURCE.find("self.window.navigate(").expect("navigate");
    assert!(muted < loaded);
}

// Closing a webview lets the messages of other programs in. Left to the end of its window, it
// closes while the runtime holds its list of windows, and a message that asks for the list then
// ends the app.
#[test]
fn the_webview_is_closed_before_its_window_is_destroyed() {
    let end = SOURCE.split("fn end(").nth(1).expect("the end of a window");
    let closed = end.find(".Close()").expect("a close");
    let destroyed = end.find("window.destroy()").expect("a destroy");

    assert!(closed < destroyed);
    assert!(SOURCE.contains("Self::end(&self.window)"));
}
