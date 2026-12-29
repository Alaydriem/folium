use common::structs::BackupRepo;

// Where a repo that joins the list comes from.
pub(crate) enum ListOrigin<'a> {
    // A folder or a clone, with the settings of a new repo.
    Folder,
    // A notebook that the person made, with what they chose for it.
    Made {
        name: Option<String>,
        dye: Option<String>,
        icon: Option<String>,
    },
    // A repo of the backup.
    Waiting(&'a BackupRepo),
}
