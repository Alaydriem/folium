use std::path::Path;

use folium_lib::host::MarkdownFiles;
use windows::Win32::System::Registry::{
    HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegDeleteTreeW, RegGetValueW, RegSetKeyValueW,
};
use windows::core::{HSTRING, PCWSTR};

const PROGRAM: &str = r"C:\Tools\Folium builds\Folium-26.exe";
const NEWER: &str = r"C:\Tools\Folium builds\Folium-27.exe";
const ENDINGS: [&str; 2] = [".md", ".markdown"];

// A key of one test in the registry, which goes away with the test.
struct TestKey {
    base: String,
}

impl TestKey {
    const PREFIX: &str = r"Software\Folium-test-";

    fn new() -> Self {
        Self {
            base: format!("{}{}", Self::PREFIX, uuid::Uuid::new_v4()),
        }
    }

    fn register(&self, program: &str) -> bool {
        MarkdownFiles::new(&self.base)
            .register(Path::new(program))
            .expect("a registration")
    }

    // The empty name is the default value of a key.
    fn value(&self, key: &str, name: &str) -> Option<String> {
        let key = HSTRING::from(format!(r"{}\{key}", self.base));
        let name = HSTRING::from(name);
        let mut data = [0u16; 512];
        let mut size = std::mem::size_of_val(&data) as u32;
        let read = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                &key,
                &name,
                RRF_RT_REG_SZ,
                None,
                Some(data.as_mut_ptr().cast()),
                Some(&mut size),
            )
        };
        read.is_ok().then(|| {
            String::from_utf16_lossy(&data[..size as usize / 2])
                .trim_end_matches('\0')
                .to_string()
        })
    }

    fn set_default(&self, key: &str, text: &str) {
        let key = HSTRING::from(format!(r"{}\{key}", self.base));
        let data: Vec<u16> = text.encode_utf16().chain([0]).collect();
        unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                &key,
                PCWSTR::null(),
                REG_SZ.0,
                Some(data.as_ptr().cast()),
                (data.len() * 2) as u32,
            )
        }
        .ok()
        .expect("a value of the test");
    }
}

impl Drop for TestKey {
    fn drop(&mut self) {
        // Nothing but the key of a test is ever removed.
        if self.base.starts_with(Self::PREFIX) {
            let _ = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(&self.base)) };
        }
    }
}

#[test]
fn the_type_opens_a_file_with_the_program() {
    let key = TestKey::new();

    assert!(key.register(PROGRAM));

    assert_eq!(
        key.value(r"Classes\Folium.Markdown\shell\open\command", ""),
        Some(format!(r#""{PROGRAM}" "%1""#))
    );
    assert_eq!(
        key.value(r"Classes\Folium.Markdown", "").as_deref(),
        Some("Markdown file")
    );
    assert_eq!(
        key.value(r"Classes\Folium.Markdown\DefaultIcon", ""),
        Some(format!(r#""{PROGRAM}",0"#))
    );
}

#[test]
fn folium_is_offered_for_both_endings() {
    let key = TestKey::new();

    key.register(PROGRAM);

    for ending in ENDINGS {
        let offered = format!(r"Classes\{ending}\OpenWithProgids");
        assert_eq!(key.value(&offered, "Folium.Markdown").as_deref(), Some(""));
        assert_eq!(
            key.value(r"Folium\Capabilities\FileAssociations", ending)
                .as_deref(),
            Some("Folium.Markdown")
        );
    }
    assert_eq!(
        key.value(r"Folium\Capabilities", "ApplicationName")
            .as_deref(),
        Some("Folium")
    );
    assert!(
        key.value(r"Folium\Capabilities", "ApplicationDescription")
            .is_some()
    );
    assert_eq!(
        key.value("RegisteredApplications", "Folium"),
        Some(format!(r"{}\Folium\Capabilities", key.base))
    );
}

#[test]
fn the_default_of_an_ending_stays() {
    let key = TestKey::new();
    key.set_default(r"Classes\.md", "Other.Editor");

    key.register(PROGRAM);

    assert_eq!(
        key.value(r"Classes\.md", "").as_deref(),
        Some("Other.Editor")
    );
    assert_eq!(key.value(r"Classes\.markdown", ""), None);
}

#[test]
fn a_second_start_changes_nothing() {
    let key = TestKey::new();
    key.register(PROGRAM);

    assert!(!key.register(PROGRAM));
}

// A new version is a program with another name. The choice of the person names the type.
#[test]
fn a_new_program_takes_over_the_type() {
    let key = TestKey::new();
    key.register(PROGRAM);

    assert!(key.register(NEWER));

    assert_eq!(
        key.value(r"Classes\Folium.Markdown\shell\open\command", ""),
        Some(format!(r#""{NEWER}" "%1""#))
    );
    assert_eq!(
        key.value(r"Classes\.md\OpenWithProgids", "Folium.Markdown")
            .as_deref(),
        Some("")
    );
}
