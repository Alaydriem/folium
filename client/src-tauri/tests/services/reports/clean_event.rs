use std::borrow::Cow;

use folium_lib::services::reports::{BoxTransport, CleanEvent, DeviceFacts, ReportBox};
use sentry::protocol::{
    Breadcrumb, Context, DebugImage, DebugMeta, Event, Exception, Frame, Level, Map, Request,
    Stacktrace, SymbolicDebugImage, User, Value,
};
use sentry::types::{CodeId, DebugId, Uuid};
use sentry::{Envelope, Transport};
use tempfile::TempDir;

// A report that holds all the things that must not leave the device, and one frame of each kind.
struct Hostile;

impl Hostile {
    const ID: &str = "2f1c1a52-6d0e-4b53-9c3f-0a8b6f0d9a11";

    fn facts() -> DeviceFacts {
        DeviceFacts {
            version: "1.2.3".to_string(),
            system: "Windows".to_string(),
            system_version: "10.0.1".to_string(),
            form: "computer".to_string(),
            model: None,
        }
    }

    fn frame(path: &str, address: u64) -> Frame {
        Frame {
            function: Some("folium_lib::services::files::FileService::save".to_string()),
            filename: Some("garden of Robin.md".to_string()),
            abs_path: Some(path.to_string()),
            lineno: Some(42),
            instruction_addr: Some(address.into()),
            package: Some(r"C:\Users\robin\Folium\folium.exe".to_string()),
            context_line: Some("the roses of Robin".to_string()),
            vars: Map::from([("note".to_string(), Value::from("the roses of Robin"))]),
            ..Default::default()
        }
    }

    fn image(path: &str, address: u64) -> DebugImage {
        SymbolicDebugImage {
            name: path.to_string(),
            arch: None,
            image_addr: address.into(),
            image_size: 0x1000,
            image_vmaddr: 0.into(),
            id: DebugId::from_uuid(Uuid::from_u128(7)),
            code_id: Some(CodeId::new("c0de".to_string())),
            debug_file: Some(r"C:\Users\robin\build\folium.pdb".to_string()),
        }
        .into()
    }

    fn event() -> Event<'static> {
        let paths = [
            r"C:\Users\robin\.cargo\registry\src\index.crates.io-1949cf8c\tokio-1.0.0\src\lib.rs",
            "/home/robin/.cargo/git/checkouts/curia-f5347380f64f2eef/0dfb156/src/lib.rs",
            r"/rustc/0123456789abcdef\library\core\src\str\mod.rs",
            r"client\src-tauri\src\app_setup.rs",
            r"C:\Users\robin\Documents\garden\plan.rs",
            "/home/robin/garden/plan.rs",
        ];
        let frames = paths
            .iter()
            .enumerate()
            .map(|(at, path)| Self::frame(path, 0x1000 + at as u64))
            .collect();
        Event {
            level: Level::Fatal,
            message: Some("no note Robin/garden.md".to_string()),
            culprit: Some("the roses of Robin".to_string()),
            transaction: Some("the roses of Robin".to_string()),
            logger: Some("robin".to_string()),
            server_name: Some(Cow::Borrowed("Robins-Desktop")),
            user: Some(User {
                id: Some("robin".to_string()),
                email: Some("robin@example.org".to_string()),
                username: Some("Robin".to_string()),
                ..Default::default()
            }),
            request: Some(Request {
                data: Some("the roses of Robin".to_string()),
                ..Default::default()
            }),
            contexts: Map::from([(
                "robin".to_string(),
                Context::Other(Map::from([(
                    "folder".to_string(),
                    Value::from(r"C:\Users\robin"),
                )])),
            )]),
            breadcrumbs: vec![Breadcrumb {
                message: Some("opened the roses of Robin".to_string()),
                ..Default::default()
            }]
            .into(),
            tags: Map::from([("notebook".to_string(), "Robin garden".to_string())]),
            extra: Map::from([("address".to_string(), Value::from("git.example.org/robin"))]),
            exception: vec![Exception {
                ty: "panic".to_string(),
                value: Some("byte index 1 is inside the roses of Robin".to_string()),
                stacktrace: Some(Stacktrace {
                    frames,
                    ..Default::default()
                }),
                ..Default::default()
            }]
            .into(),
            debug_meta: Cow::Owned(DebugMeta {
                images: vec![
                    Self::image(r"C:\Users\robin\AppData\Local\Folium\folium.exe", 0x1000),
                    Self::image("/home/robin/apps/libother.so", 0x9000),
                ],
                ..Default::default()
            }),
            ..Default::default()
        }
    }

    // The bytes of the file that the clean report is written to.
    fn file() -> String {
        let data: TempDir = tempfile::tempdir().unwrap();
        let waiting = ReportBox::new(data.path().to_path_buf());
        let clean = CleanEvent::of(Self::event(), &Self::facts(), Self::ID);
        BoxTransport::new(waiting.clone()).send_envelope(Envelope::from(clean));
        let reports = waiting.waiting();
        assert_eq!(reports.len(), 1);
        String::from_utf8(reports[0].bytes().unwrap()).unwrap()
    }
}

#[test]
fn a_path_of_the_person_is_not_in_the_report() {
    let file = Hostile::file();

    for hidden in [
        "robin", "Robin", "roses", "garden", "Users", "/home", "C:", ".cargo", "c0de", ".pdb",
        "libother",
    ] {
        assert!(!file.contains(hidden), "{hidden}: {file}");
    }
    for kept in [
        "\"filename\":\"tokio-1.0.0/src/lib.rs\"",
        "\"filename\":\"curia/src/lib.rs\"",
        "\"filename\":\"rust/library/core/src/str/mod.rs\"",
        "\"filename\":\"client/src-tauri/src/app_setup.rs\"",
        "\"name\":\"folium.exe\"",
        "\"lineno\":42",
        "\"function\":\"folium_lib::services::files::FileService::save\"",
        "\"release\":\"folium@1.2.3\"",
        Hostile::ID,
    ] {
        assert!(file.contains(kept), "{kept}: {file}");
    }
}

#[test]
fn the_name_of_the_computer_is_not_in_the_report() {
    let file = Hostile::file();

    assert!(!file.contains("Robins-Desktop"), "{file}");
    assert!(!file.contains("server_name"), "{file}");
    for variable in ["COMPUTERNAME", "HOSTNAME", "USERNAME", "USER"] {
        if let Ok(name) = std::env::var(variable)
            && name.len() > 2
        {
            let held = file.to_lowercase().contains(&name.to_lowercase());
            assert!(!held, "{variable}: {file}");
        }
    }
}
