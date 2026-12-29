use serde::{Deserialize, Serialize};

// The settings of Folium that move to a new phone.
#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct BackupSettings {
    pub author_name: Option<String>,
    pub author_email: Option<String>,
    pub show_marks: bool,
    pub external_content: bool,
    pub relay_address: Option<String>,
}
