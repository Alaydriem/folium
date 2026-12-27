use chrono::Utc;
use folium_lib::logging::JsonFormatter;
use tauri_plugin_curia::curia::{Fields, Level, LogEvent};

#[test]
fn a_field_cannot_shadow_the_line_keys() {
    let mut fields = Fields::new();
    fields.insert("msg", "forged");
    fields.insert("level", "error");
    fields.insert("repo_id", "a1");

    let event = LogEvent {
        level: Level::Info,
        target: "folium".to_string(),
        message: "real".to_string(),
        fields,
        timestamp: Utc::now(),
        file: None,
        line: None,
    };

    let line: serde_json::Value =
        serde_json::from_str(&JsonFormatter::new().formatter()(&event)).unwrap();

    assert_eq!(line["msg"], "real");
    assert_eq!(line["level"], "info");
    assert_eq!(line["repo_id"], "a1");
}
