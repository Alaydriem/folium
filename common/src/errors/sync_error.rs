use crate::structs::RepoPath;
use crate::structs::sync::backend::BusyState;

// The texts never hold a credential.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SyncError {
    #[error("the folder is not a git repo")]
    NotARepo,
    #[error("the folder is not empty")]
    NotEmpty,
    #[error("another program is using the repo")]
    Busy(BusyState),
    #[error("no branch is checked out")]
    Detached,
    #[error("git config names no author")]
    AuthorMissing,
    #[error("the remote refused the credentials")]
    Auth,
    #[error("the remote cannot be reached: {0}")]
    Network(String),
    #[error("the sync was stopped")]
    Stopped,
    // Incoming changes to files that a git filter handles. Folium cannot write them.
    #[error("the incoming changes touch {} files with a git filter", paths.len())]
    FilteredFiles { paths: Vec<RepoPath> },
    #[error("the remote history has no commit in common with this repo")]
    UnrelatedHistories,
    #[error("the server has no git repo at this address")]
    NoRepoThere,
    #[error("another program moved the branch")]
    RepoMoved,
    #[error("the folder was not scanned since the last commit or merge")]
    NotScanned,
    #[error("the repo uses a sparse checkout, which Folium does not support")]
    SparseCheckout,
    #[error("the server's certificate is not trusted: {0}")]
    Certificate(String),
    #[error("the file is not in that version")]
    NotFound,
    #[error("git: {0}")]
    Git(String),
    #[error("file: {0}")]
    Io(String),
}
