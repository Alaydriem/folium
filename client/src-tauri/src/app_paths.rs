use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq)]
pub struct AppPaths {
    // Repo list, settings, trash and artifact storage.
    pub data_dir: PathBuf,
    // Previews and other files that can be made again.
    pub cache_dir: PathBuf,
}

impl AppPaths {
    pub fn new(data_dir: PathBuf, cache_dir: PathBuf) -> Self {
        Self {
            data_dir,
            cache_dir,
        }
    }
}
