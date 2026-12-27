use crate::structs::RepoPath;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenamedFile {
    pub from: RepoPath,
    pub to: RepoPath,
}
