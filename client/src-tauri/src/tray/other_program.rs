use std::path::{Path, PathBuf};

// Another program file that was started while Folium runs, such as a newer version.
pub struct OtherProgram;

impl OtherProgram {
    // The file name of the second start when it is another program than the one that runs. The
    // argument is only compared: nothing is started by it.
    pub fn name(running: &Path, argument: &str, folder: &Path) -> Option<String> {
        let started = folder.join(argument);
        let name = started.file_name()?.to_str()?.to_string();
        let found = Self::resolved(&started);
        // A name that was found on the search path is not a file of this folder.
        let same = match (&found, Self::resolved(running)) {
            (Some(found), Some(running)) => *found == running || Self::mounted(found, &running),
            _ => Self::same_name(running, &started),
        };
        (!same).then_some(name)
    }

    fn resolved(path: &Path) -> Option<PathBuf> {
        let exe = std::env::consts::EXE_EXTENSION;
        path.canonicalize().ok().or_else(|| {
            (!exe.is_empty() && path.extension().is_none())
                .then(|| path.with_extension(exe).canonicalize().ok())
                .flatten()
        })
    }

    // An AppImage is mounted at another place for each start.
    fn mounted(first: &Path, second: &Path) -> bool {
        let inside = |path: &Path| path.to_string_lossy().contains("/.mount_");
        inside(first) && inside(second) && first.file_name() == second.file_name()
    }

    fn same_name(running: &Path, started: &Path) -> bool {
        let stem = |path: &Path| {
            path.file_stem()
                .map(|stem| stem.to_string_lossy().to_lowercase())
        };
        stem(running) == stem(started)
    }
}
