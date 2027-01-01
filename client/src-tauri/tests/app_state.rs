// The app state needs a running app, so the calls are read in the source.
const SOURCE: &str = include_str!("../src/app_state.rs");

struct Source;

impl Source {
    fn body(signature: &str) -> &'static str {
        let from = SOURCE.find(signature).expect(signature);
        let length = SOURCE[from..].find("\n    }").expect("the end");
        &SOURCE[from..from + length]
    }
}

#[test]
fn the_waiting_storage_is_saved_when_the_app_stops_or_goes_back() {
    for signature in ["pub async fn stop(", "pub fn backgrounded("] {
        assert!(
            Source::body(signature).contains("self.artifacts.flush();"),
            "{signature}"
        );
    }
}

#[test]
fn the_front_of_the_window_is_told_as_it_comes_and_goes() {
    for (signature, call) in [
        ("pub fn resumed(", "self.front.set(true);"),
        ("pub fn backgrounded(", "self.front.set(false);"),
        ("pub async fn start(", "self.front.set(true);"),
        ("pub async fn set_app_settings(", "self.front.look();"),
    ] {
        assert!(Source::body(signature).contains(call), "{signature}");
    }
}
