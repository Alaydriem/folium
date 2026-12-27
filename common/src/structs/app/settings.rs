use std::fmt;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct AppSettings {
    pub device_name: String,
    pub show_marks: bool,
    // Pages may load scripts, pictures and data over https and wss.
    #[serde(default)]
    pub external_content: bool,
    // Used for commits when git config has no name.
    pub author_name: Option<String>,
    pub author_email: Option<String>,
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
