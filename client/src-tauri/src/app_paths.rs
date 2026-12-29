use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq)]
pub struct AppPaths {
    // Repo list, settings, trash and artifact storage.
    pub data_dir: PathBuf,
    // Previews and other files that can be made again.
    pub cache_dir: PathBuf,
    // Where a new notebook goes when the person picks no other folder.
    pub documents_dir: PathBuf,
}

impl AppPaths {
    pub fn new(data_dir: PathBuf, cache_dir: PathBuf) -> Self {
        // Inside the data folder, so that only the app itself names the Documents folder.
        let documents_dir = data_dir.join("Documents");
        Self {
            data_dir,
            cache_dir,
            documents_dir,
        }
    }
}
