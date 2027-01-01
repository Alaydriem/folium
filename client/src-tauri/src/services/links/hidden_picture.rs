use std::path::PathBuf;

use common::structs::{EntryKind, RepoPath};

use super::{DiskPlace, LinkForm, LinkResolver, NoteParser};
use crate::services::files::PathGuard;

// A picture in a hidden folder of a notebook, such as `.github`. The index does not hold these
// folders, so the disk is asked for the exact path that a Markdown link names.
pub struct HiddenPicture;

impl HiddenPicture {
    // The paths to look at, the nearest to the note first. Empty for a link that names no picture.
    pub fn candidates(raw: &str, from: &RepoPath) -> Vec<RepoPath> {
        let Some(link) = NoteParser::parse(raw).into_iter().next() else {
            return Vec::new();
        };
        if link.form != LinkForm::Markdown {
            return Vec::new();
        }
        LinkResolver::bases(from.as_str(), &link.target)
            .into_iter()
            .flatten()
            .filter_map(|path| DiskPlace::picture(&path))
            .collect()
    }

    // Reads the disk: call it on a blocking thread.
    pub fn find(
        repo_id: &str,
        root: PathBuf,
        candidates: &[RepoPath],
    ) -> Result<Option<String>, anyhow::Error> {
        let guard = PathGuard::new(root)?;
        Ok(candidates
            .iter()
            .filter_map(|path| DiskPlace::find(repo_id, &guard, path))
            // The disk can spell a name in another way than the link.
            .find(|place| {
                place.kind != EntryKind::Folder && DiskPlace::picture(&place.path).is_some()
            })
            .map(|place| place.path))
    }
}
