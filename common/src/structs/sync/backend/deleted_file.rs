use crate::structs::RepoPath;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeletedFile {
    pub path: RepoPath,
    // A file with the same name and content is still somewhere in the repo folder.
    pub still_on_disk: bool,
}
