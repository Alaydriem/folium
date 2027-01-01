use common::structs::RepoPath;

// What one address of the protocol may give.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum ArtifactGrant {
    // The files of an artifact: its folder and the folders below it. None is the repo root.
    Folder {
        repo_id: String,
        folder: Option<RepoPath>,
        // Never loads external content, whatever the setting says.
        closed: bool,
    },
    // The files of a folder as one sync of a notebook holds them.
    Past {
        repo_id: String,
        // The id of the sync.
        id: String,
        folder: Option<RepoPath>,
        closed: bool,
    },
    // One image that a note shows.
    File {
        repo_id: String,
        path: RepoPath,
    },
    // One image, and the page that shows only it.
    Copy {
        repo_id: String,
        path: RepoPath,
    },
}
