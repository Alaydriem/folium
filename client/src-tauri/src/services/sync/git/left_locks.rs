use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use tauri_plugin_curia::curia;
use walkdir::WalkDir;

// The lock files of git that a stop of Folium can leave behind, and that stop each later sync.
// Only for a repo that no other program can reach, before the first sync of this process, and
// under the write lock of the repo. Else a lock can belong to work that is in progress.
pub struct LeftLocks;

impl LeftLocks {
    const NAMES: [&'static str; 2] = ["index.lock", "HEAD.lock"];

    // False when a lock is still there.
    pub fn remove(root: &Path) -> bool {
        let git = root.join(".git");
        // A link or a file leads to a git folder in another place.
        if !git.symlink_metadata().is_ok_and(|data| data.is_dir()) {
            return true;
        }
        let refs = WalkDir::new(git.join("refs"))
            .into_iter()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_file())
            .map(walkdir::DirEntry::into_path)
            .filter(|path| path.extension().is_some_and(|end| end == "lock"));
        let mut gone = true;
        for lock in Self::NAMES
            .map(|name| git.join(name))
            .into_iter()
            .chain(refs)
        {
            match fs::remove_file(&lock) {
                Ok(()) => curia::info!("removed a git lock that a stop left behind"),
                Err(e) if e.kind() == ErrorKind::NotFound => {}
                Err(e) => {
                    curia::warn!("a git lock stays", { "error": e.to_string() });
                    gone = false;
                }
            }
        }
        gone
    }
}
