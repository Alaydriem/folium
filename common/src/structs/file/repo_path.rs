use std::fmt;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Deserializer, Serialize, Serializer, de};
use ts_rs::TS;

use crate::errors::PathError;

// A path relative to a repo root, with `/` between parts. It cannot name anything outside the root
// by its text. It does not look at the disk, so a symbolic link is for the file service to check.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/", type = "string")]
pub struct RepoPath(String);

impl RepoPath {
    pub fn new(raw: &str) -> Result<Self, PathError> {
        Self::new_on(raw, cfg!(windows))
    }

    // `windows` says whose names count: only Windows reads a device name, a colon or a trailing
    // dot or space as something else, so a file from a Mac still opens on a Mac.
    pub fn new_on(raw: &str, windows: bool) -> Result<Self, PathError> {
        if raw.contains('\0') {
            return Err(PathError::Nul);
        }
        if raw.contains('\\') {
            return Err(PathError::Backslash);
        }
        if raw.starts_with('/') {
            return Err(PathError::Absolute);
        }
        if matches!(raw.as_bytes(), [drive, b':', ..] if drive.is_ascii_alphabetic()) {
            return Err(PathError::DriveLetter);
        }
        for part in raw.split('/') {
            Self::check_part(part)?;
            if windows {
                Self::check_windows_name(part)?;
            }
        }
        Ok(Self(raw.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    // None for an entry in the repo root.
    pub fn parent(&self) -> Option<Self> {
        self.0
            .rsplit_once('/')
            .map(|(folder, _)| Self(folder.to_string()))
    }

    pub fn file_name(&self) -> &str {
        self.0.rsplit_once('/').map_or(&self.0, |(_, name)| name)
    }

    pub fn join(&self, name: &str) -> Result<Self, PathError> {
        if name.contains('/') {
            return Err(PathError::Separator);
        }
        Self::new(&format!("{}/{name}", self.0))
    }

    pub fn to_path(&self, root: &Path) -> PathBuf {
        let mut path = root.to_path_buf();
        path.extend(self.0.split('/'));
        path
    }

    // For a name that Folium makes: it must work on every platform that syncs the repo.
    pub fn check_portable(&self) -> Result<(), PathError> {
        self.0.split('/').try_for_each(|part| {
            Self::check_windows_name(part)?;
            Self::check_new_name(part)
        })
    }

    fn check_part(part: &str) -> Result<(), PathError> {
        if part.is_empty() {
            return Err(PathError::EmptyPart);
        }
        if part == ".." {
            return Err(PathError::Parent);
        }
        if part == "." {
            return Err(PathError::TrailingDotOrSpace);
        }
        if Self::is_git_folder(part) {
            return Err(PathError::GitFolder);
        }
        Ok(())
    }

    // A write there can run code through a hook. Windows drops trailing dots and spaces, ignores
    // case and knows the folder by its short name too.
    fn is_git_folder(part: &str) -> bool {
        let name = part.trim_end_matches(['.', ' ']);
        name.eq_ignore_ascii_case(".git") || name.eq_ignore_ascii_case("git~1")
    }

    fn check_windows_name(part: &str) -> Result<(), PathError> {
        if part.contains(':') {
            return Err(PathError::Colon);
        }
        // Windows drops these, so two different texts would name one file.
        if part.ends_with('.') || part.ends_with(' ') {
            return Err(PathError::TrailingDotOrSpace);
        }
        if Self::is_device_name(part) {
            return Err(PathError::DeviceName);
        }
        Ok(())
    }

    // Windows cannot make these either. They are no reason to refuse a file that is there.
    fn check_new_name(part: &str) -> Result<(), PathError> {
        let refused = |c: char| c.is_control() || matches!(c, '?' | '*' | '<' | '>' | '|' | '"');
        if part.contains(refused) {
            return Err(PathError::BadCharacter);
        }
        let stem = part.split('.').next().unwrap_or(part).trim_end();
        let stem = stem.to_ascii_uppercase();
        let port = stem
            .strip_prefix("COM")
            .or_else(|| stem.strip_prefix("LPT"));
        if matches!(stem.as_str(), "CONIN$" | "CONOUT$")
            || matches!(port, Some("\u{b9}" | "\u{b2}" | "\u{b3}"))
        {
            return Err(PathError::DeviceName);
        }
        Ok(())
    }

    fn is_device_name(part: &str) -> bool {
        let stem = part
            .split('.')
            .next()
            .unwrap_or(part)
            .trim_end()
            .to_ascii_uppercase();
        match stem.as_str() {
            "CON" | "PRN" | "AUX" | "NUL" => true,
            _ => matches!(
                stem.strip_prefix("COM")
                    .or_else(|| stem.strip_prefix("LPT")),
                Some("1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9")
            ),
        }
    }
}

impl TryFrom<String> for RepoPath {
    type Error = PathError;

    fn try_from(raw: String) -> Result<Self, Self::Error> {
        Self::new(&raw)
    }
}

impl From<RepoPath> for String {
    fn from(path: RepoPath) -> Self {
        path.0
    }
}

impl Serialize for RepoPath {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.0)
    }
}

// Checked here, so a command argument or a DTO can never hold a path that was not checked.
impl<'de> Deserialize<'de> for RepoPath {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Self::new(&raw).map_err(de::Error::custom)
    }
}

impl fmt::Display for RepoPath {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}
