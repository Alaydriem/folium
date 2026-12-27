use std::fs;
use std::io;
use std::path::Path;

use super::EntryMover;

// A rename that fails with `AlreadyExists` where a plain rename would take the place of the
// target. A change of only the letter case still works.
pub struct ExclusiveRename;

impl ExclusiveRename {
    pub fn run(from: &Path, to: &Path) -> io::Result<()> {
        match Self::without_replace(from, to) {
            Err(e)
                if e.kind() == io::ErrorKind::AlreadyExists && EntryMover::same_entry(from, to) =>
            {
                fs::rename(from, to)
            }
            Err(e) if Self::is_unsupported(&e) => Self::link_or_check(from, to),
            result => result,
        }
    }

    #[cfg(windows)]
    fn without_replace(from: &Path, to: &Path) -> io::Result<()> {
        use windows_sys::Win32::Storage::FileSystem::MoveFileExW;

        let (from, to) = (Self::wide(from)?, Self::wide(to)?);
        // SAFETY: both texts end with a NUL and live until the call returns.
        let moved = unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) };
        if moved == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(())
        }
    }

    // The resolved folder has the form that takes a long path.
    #[cfg(windows)]
    fn wide(path: &Path) -> io::Result<Vec<u16>> {
        use std::os::windows::ffi::OsStrExt;

        let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
            return Err(io::ErrorKind::InvalidInput.into());
        };
        let full = fs::canonicalize(folder)?.join(name);
        Ok(full.as_os_str().encode_wide().chain([0]).collect())
    }

    #[cfg(any(target_os = "linux", target_os = "android"))]
    fn without_replace(from: &Path, to: &Path) -> io::Result<()> {
        // RENAME_NOREPLACE; not every libc of Android names it.
        const NO_REPLACE: libc::c_uint = 1;

        let (from, to) = (Self::text(from)?, Self::text(to)?);
        // SAFETY: both texts end with a NUL and live until the call returns.
        let result = unsafe {
            libc::syscall(
                libc::SYS_renameat2,
                libc::AT_FDCWD,
                from.as_ptr(),
                libc::AT_FDCWD,
                to.as_ptr(),
                NO_REPLACE,
            )
        };
        if result == 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }

    #[cfg(any(target_os = "macos", target_os = "ios"))]
    fn without_replace(from: &Path, to: &Path) -> io::Result<()> {
        let (from, to) = (Self::text(from)?, Self::text(to)?);
        // SAFETY: both texts end with a NUL and live until the call returns.
        let result = unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) };
        if result == 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }

    #[cfg(unix)]
    fn text(path: &Path) -> io::Result<std::ffi::CString> {
        use std::os::unix::ffi::OsStrExt;

        std::ffi::CString::new(path.as_os_str().as_bytes())
            .map_err(|_| io::ErrorKind::InvalidInput.into())
    }

    #[cfg(unix)]
    fn is_unsupported(error: &io::Error) -> bool {
        matches!(
            error.raw_os_error(),
            Some(code) if [libc::ENOSYS, libc::EINVAL, libc::ENOTSUP, libc::EOPNOTSUPP]
                .contains(&code)
        )
    }

    #[cfg(not(unix))]
    fn is_unsupported(_error: &io::Error) -> bool {
        false
    }

    // For a file system without the call above. A hard link cannot take the place of an entry.
    // Without hard links the check is directly before the rename, and each new try runs it again.
    fn link_or_check(from: &Path, to: &Path) -> io::Result<()> {
        if from.symlink_metadata()?.is_file() {
            match fs::hard_link(from, to) {
                Ok(()) => {
                    return fs::remove_file(from).inspect_err(|_| {
                        let _ = fs::remove_file(to);
                    });
                }
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Err(e),
                Err(_) => {}
            }
        }
        if to.symlink_metadata().is_ok() && !EntryMover::same_entry(from, to) {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        fs::rename(from, to)
    }
}
