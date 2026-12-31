use std::ffi::OsStr;

// One of several test programs that run at the same time, each with folders of its own.
pub struct TestInstance;

impl TestInstance {
    pub const VARIABLE: &str = "FOLIUM_TEST_INSTANCE";
    pub const PORT: &str = "FOLIUM_TEST_PORT";
    const TEST: &str = ".e2e";

    // Only the identifier of the test program takes a name, so that no name reaches the data of
    // an installed Folium.
    pub fn identifier(written: &str, name: &OsStr) -> Option<String> {
        let name = name.to_str()?;
        let plain = !name.is_empty()
            && name
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        (plain && written.ends_with(Self::TEST)).then(|| format!("{written}.{name}"))
    }

    // The arguments of the window, with the port that a run drives the page over. WebView2 takes
    // no arguments from the environment of an administrator, as on a build server.
    pub fn browser_arguments(written: &str, port: &OsStr) -> Option<String> {
        let port: u16 = port.to_str()?.parse().ok()?;
        // A window that another one covers still draws.
        Some(format!(
            "{written} --remote-debugging-port={port} --disable-backgrounding-occluded-windows"
        ))
    }
}
