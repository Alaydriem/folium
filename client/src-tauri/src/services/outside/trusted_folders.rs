use std::path::Path;

use crate::services::repos::RootPlace;

// The folders that the person chose, below which a page of an outside file loads by itself.
pub struct TrustedFolders;

impl TrustedFolders {
    // Judged by where the file really is, so a link out of a folder is not below it.
    pub fn holds(folders: &[String], file: &Path) -> bool {
        let file = RootPlace::real(file);
        folders
            .iter()
            .map(Path::new)
            // An empty path would be a start of every path.
            .filter(|folder| folder.is_absolute())
            .any(|folder| file.starts_with(RootPlace::real(folder)))
    }
}
