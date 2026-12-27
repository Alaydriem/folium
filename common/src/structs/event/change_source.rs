use serde::{Deserialize, Serialize};
use ts_rs::TS;

// Who changed the files of a repo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub enum ChangeSource {
    // The editor saved a note.
    Saved,
    // Create, rename, duplicate, delete, attach or restore.
    Action,
    // Another program.
    Outside,
    // The sync wrote files.
    Sync,
}
