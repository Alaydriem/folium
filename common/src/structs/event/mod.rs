pub mod branch_missing;
pub mod change_source;
pub mod look_changed;
pub mod note_marked;
pub mod preview_taken;
pub mod repo_changed;
pub mod sync_state_changed;
pub mod sync_trouble_changed;

pub use branch_missing::BranchMissing;
pub use change_source::ChangeSource;
pub use look_changed::LookChanged;
pub use note_marked::NoteMarked;
pub use preview_taken::PreviewTaken;
pub use repo_changed::RepoChanged;
pub use sync_state_changed::SyncStateChanged;
pub use sync_trouble_changed::SyncTroubleChanged;

use crate::structs::{CloneProgress, SetupProgress, UsageEvent};

// One event inside the Rust app. It does not cross to the page as it is.
#[derive(Debug, Clone, PartialEq)]
pub enum AppEvent {
    RepoChanged(RepoChanged),
    // A note got a mark. The page cannot tell by itself when that is.
    NoteMarked(NoteMarked),
    SyncState(SyncStateChanged),
    SyncTrouble(SyncTroubleChanged),
    RepoAdded { repo_id: String },
    // Its name or its settings changed.
    RepoUpdated { repo_id: String },
    RepoRemoved { repo_id: String },
    // The list of repos that wait for a download changed.
    WaitingChanged,
    BranchMissing(BranchMissing),
    CloneProgress(CloneProgress),
    SyncSetup(SetupProgress),
    PreviewTaken(PreviewTaken),
    // The person tapped a notice about a repo that does not sync.
    OpenSync,
    // Another app handed Folium a link.
    OpenLink,
    // The system handed Folium a file.
    OpenFile,
    // Another program changed a watched file outside the notebooks.
    OutsideChanged(RepoChanged),
    // The operator came back to the app.
    Resumed,
    // The person left a note of one repo, or with None all of them.
    Left { repo_id: Option<String> },
    // Something that a usage report tells.
    Usage(UsageEvent),
}
