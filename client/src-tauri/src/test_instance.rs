use std::ffi::OsStr;

// One of several test programs that run at the same time, each with folders of its own.
pub struct TestInstance;

impl TestInstance {
    pub const VARIABLE: &str = "FOLIUM_TEST_INSTANCE";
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
}
