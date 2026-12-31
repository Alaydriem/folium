use std::fs;
use std::path::{Component, Path, PathBuf};

use common::structs::EntryKind;
#[cfg(desktop)]
use tauri::AppHandle;

#[cfg(desktop)]
use super::FileRequest;
use crate::services::files::TreeBuilder;
#[cfg(desktop)]
use crate::tray::Background;

// Where the files of the system come in.
pub struct FileDoor;

impl FileDoor {
    // The Markdown files that the arguments of a start name, each one once. The first argument is
    // the program. A path that is not full is read from `folder`.
    pub fn files(arguments: &[String], folder: &Path) -> Vec<PathBuf> {
        let mut files = Vec::new();
        for argument in arguments.iter().skip(1) {
            if argument.starts_with("--") || argument.starts_with("folium:") {
                continue;
            }
            // Linux hands a file over as an address.
            let file = match argument.starts_with("file:") {
                true => tauri::Url::parse(argument)
                    .ok()
                    .and_then(|address| Self::addressed(&address)),
                false => Self::file(&folder.join(argument)),
            };
            if let Some(file) = file
                && !files.contains(&file)
            {
                files.push(file);
            }
        }
        files
    }

    // The files that started Folium. The window shows also after a sign-in start, and for a file
    // that another start handed over while this one was set up.
    #[cfg(desktop)]
    pub(crate) fn open(app: &AppHandle) {
        let arguments: Vec<String> = std::env::args_os()
            .map(|argument| argument.to_string_lossy().into_owned())
            .collect();
        let folder = std::env::current_dir().unwrap_or_default();
        FileRequest::put(Self::files(&arguments, &folder));
        if FileRequest::waits() {
            Background::show(app);
        }
    }

    // macOS hands over files as addresses, not as arguments.
    #[cfg(target_os = "macos")]
    pub(crate) fn opened(app: &AppHandle, addresses: &[tauri::Url]) {
        let files = addresses.iter().filter_map(Self::addressed).collect();
        Self::came(app, files);
    }

    #[cfg(desktop)]
    pub(crate) fn came(app: &AppHandle, files: Vec<PathBuf>) {
        if files.is_empty() {
            return;
        }
        FileRequest::put(files);
        Background::show(app);
    }

    // The file that a `file:` address of this computer names.
    fn addressed(address: &tauri::Url) -> Option<PathBuf> {
        if address.scheme() != "file" || address.host_str().is_some() {
            return None;
        }
        Self::file(&address.to_file_path().ok()?)
    }

    fn file(path: &Path) -> Option<PathBuf> {
        let full = std::path::absolute(path).ok()?;
        // Only Windows takes a `..` away by the text, so elsewhere the disk says where it leads.
        let full = match full.components().any(|part| part == Component::ParentDir) {
            true => fs::canonicalize(&full).ok()?,
            false => full,
        };
        let name = full.file_name()?.to_str()?;
        (TreeBuilder::kind(name) == EntryKind::Note && full.is_file()).then_some(full)
    }
}
