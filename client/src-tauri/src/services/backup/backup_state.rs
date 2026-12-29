use common::structs::BackupFile;

// What stands where the backup file goes.
pub(crate) enum BackupState {
    None,
    Read(BackupFile),
    Damaged,
    // Written by a later version of Folium.
    Later,
}
