use std::fmt;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum AddRepo {
    Open {
        root: String,
        // Sync is on from the start, when the folder has a remote.
        #[serde(default)]
        sync: bool,
        // A folder without git gets one.
        #[serde(default)]
        make: bool,
    },
    Clone {
        url: String,
        // None: a folder in the app data, for a device with no folder picker.
        root: Option<String>,
        token: Option<String>,
        // The page makes it, so that it can follow and cancel the clone.
        #[serde(default)]
        clone_id: String,
        // The new repo has sync on from the start.
        #[serde(default)]
        sync: bool,
        // The id of a repo of the backup that this downloads.
        #[serde(default)]
        #[ts(optional = nullable)]
        waiting: Option<String>,
    },
    New {
        // None: a folder in the app data.
        root: Option<String>,
        // None: the name of the folder.
        #[serde(default)]
        #[ts(optional = nullable)]
        name: Option<String>,
        #[serde(default)]
        #[ts(optional = nullable)]
        dye: Option<String>,
        #[serde(default)]
        #[ts(optional = nullable)]
        icon: Option<String>,
    },
}

// Written by hand: an address can hold a token, and neither may reach a log.
impl fmt::Debug for AddRepo {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (name, root) = match self {
            Self::Open { root, .. } => ("Open", Some(root)),
            Self::Clone { root, .. } => ("Clone", root.as_ref()),
            Self::New { root, .. } => ("New", root.as_ref()),
        };
        f.debug_struct(name)
            .field("root", &root)
            .finish_non_exhaustive()
    }
}
