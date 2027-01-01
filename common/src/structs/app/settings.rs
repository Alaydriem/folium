use std::fmt;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct AppSettings {
    pub device_name: String,
    pub show_marks: bool,
    // Pages may load scripts, pictures and data over https and wss.
    #[serde(default)]
    pub external_content: bool,
    // Closing the window of a computer hides it, and the sync goes on.
    #[serde(default = "AppSettings::keeps_running")]
    pub keep_running: bool,
    #[serde(default)]
    pub start_with_system: bool,
    // No notebook syncs on this device, whatever its own settings say.
    #[serde(default)]
    pub sync_paused: bool,
    // The sync server that the person joined, or none.
    #[serde(default)]
    pub relay_address: Option<String>,
    // The notebook whose Inbox takes the ideas of this device, or the one used last.
    #[serde(default)]
    pub ideas_repo: Option<String>,
    // Pages in outside files below these folders load by themselves.
    #[serde(default)]
    pub trusted_folders: Vec<String>,
    // Used for commits when git config has no name.
    pub author_name: Option<String>,
    pub author_email: Option<String>,
    // Crashes and errors are reported until the person turns this off.
    #[serde(default = "AppSettings::reports_crashes")]
    pub crash_reports: bool,
    // Usage is sent only after a yes. None: the person was not asked.
    #[serde(default)]
    pub usage_data: Option<bool>,
}

impl AppSettings {
    fn keeps_running() -> bool {
        true
    }

    fn reports_crashes() -> bool {
        true
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            device_name: String::new(),
            show_marks: false,
            external_content: false,
            keep_running: Self::keeps_running(),
            start_with_system: false,
            sync_paused: false,
            relay_address: None,
            ideas_repo: None,
            trusted_folders: Vec::new(),
            author_name: None,
            author_email: None,
            crash_reports: Self::reports_crashes(),
            usage_data: None,
        }
    }
}

// Written by hand: the name and the email address may not reach a log.
impl fmt::Debug for AppSettings {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AppSettings")
            .field("device_name", &self.device_name)
            .field("show_marks", &self.show_marks)
            .field("external_content", &self.external_content)
            .finish_non_exhaustive()
    }
}
