pub mod change_source;
pub mod look_changed;
pub mod repo_changed;
pub mod sync_state_changed;
pub mod sync_trouble_changed;

pub use change_source::ChangeSource;
pub use look_changed::LookChanged;
pub use repo_changed::RepoChanged;
pub use sync_state_changed::SyncStateChanged;
pub use sync_trouble_changed::SyncTroubleChanged;

use crate::structs::CloneProgress;

// One event inside the Rust app. It does not cross to the page as it is.
#[derive(Debug, Clone, PartialEq)]
pub enum AppEvent {
    RepoChanged(RepoChanged),
    SyncState(SyncStateChanged),
    SyncTrouble(SyncTroubleChanged),
    RepoAdded { repo_id: String },
    // Its name or its settings changed.
    RepoUpdated { repo_id: String },
    RepoRemoved { repo_id: String },
    CloneProgress(CloneProgress),
    // The person tapped a notice about a repo that does not sync.
    OpenSync,
    // The operator came back to the app.
    Resumed,
}
