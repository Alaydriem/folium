use std::fs;
use std::io;
use std::path::Path;
use std::thread;
use std::time::Duration;

// A virus scanner or another editor can hold a file for a moment. This tries again for about one
// second before it gives up.
pub struct FileRetry;

impl FileRetry {
    const WAITS_MS: [u64; 6] = [20, 40, 80, 160, 320, 640];

    pub fn run<T>(mut action: impl FnMut() -> io::Result<T>) -> io::Result<T> {
        for wait in Self::WAITS_MS {
            match action() {
                Err(e) if Self::is_held(&e) => thread::sleep(Duration::from_millis(wait)),
                result => return result,
            }
        }
        action()
    }

    pub fn read(path: &Path) -> io::Result<Vec<u8>> {
        Self::run(|| fs::read(path))
    }

    pub fn explain(error: io::Error) -> anyhow::Error {
        if Self::is_held(&error) {
            anyhow::anyhow!("another program holds the file, or it is not allowed: {error}")
        } else {
            error.into()
        }
    }

    fn is_held(error: &io::Error) -> bool {
        // 32 and 33 are the sharing and lock errors of Windows.
        error.kind() == io::ErrorKind::PermissionDenied
            || (cfg!(windows) && matches!(error.raw_os_error(), Some(32 | 33)))
    }
}
