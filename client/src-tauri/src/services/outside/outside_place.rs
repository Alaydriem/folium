use std::path::PathBuf;

use serde::{Deserialize, Serialize};

// A top folder that is no notebook, with the id under which its files are opened.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OutsidePlace {
    pub id: String,
    pub top: PathBuf,
}
