use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::RepoColor;

// The colors of a repo that this version knows, in the order of the picker.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum Dye {
    Red,
    Orange,
    Yellow,
    Olive,
    Green,
    Mint,
    Teal,
    Blue,
    Purple,
    Pink,
    Sand,
    Gray,
}

impl Dye {
    // None for a name of a later version.
    pub fn of(name: &str) -> Option<Self> {
        serde_json::from_value(name.into()).ok()
    }

    // The closest color of an older version, which reads no other.
    pub fn nearest(self) -> RepoColor {
        match self {
            Self::Red | Self::Pink => RepoColor::Red,
            Self::Orange | Self::Yellow | Self::Sand => RepoColor::Orange,
            Self::Olive | Self::Green | Self::Mint => RepoColor::Green,
            Self::Teal | Self::Blue => RepoColor::Blue,
            Self::Purple | Self::Gray => RepoColor::Purple,
        }
    }
}
