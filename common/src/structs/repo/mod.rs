pub mod clone_phase;
pub mod clone_progress;
pub mod color;
pub mod settings;

pub use clone_phase::ClonePhase;
pub use clone_progress::CloneProgress;
pub use color::RepoColor;
pub use settings::RepoSettings;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct Repo {
    pub id: String,
    pub name: String,
    pub root: String,
    // The folder is not there now.
    pub missing: bool,
    pub settings: RepoSettings,
}
