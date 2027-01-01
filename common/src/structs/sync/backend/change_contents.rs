use super::VersionContents;
use crate::structs::VersionPlace;

// What the history holds of one file in one sync.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ChangeContents {
    // None when the sync added the file, or the version before is not on this device.
    pub before: Option<VersionPlace>,
    // Only for a note whose change can be shown.
    pub note: Option<VersionContents>,
}
