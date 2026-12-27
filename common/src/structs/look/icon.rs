use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum LookIcon {
    Folder,
    Plant,
    Water,
    Sun,
    Tool,
    People,
    Place,
    Language,
    Book,
    Star,
    Inbox,
    Image,
    Calendar,
    Palette,
    List,
    Repo,
    Graph,
    Clock,
    Note,
}
