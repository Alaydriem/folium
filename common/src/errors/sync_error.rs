use crate::structs::RepoPath;
use crate::structs::sync::backend::BusyState;

// The texts never hold a credential.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SyncError {
    #[error("the folder has no git data")]
    NotARepo,
    #[error("the folder is not empty")]
    NotEmpty,
    #[error("another program is using the notebook")]
    Busy(BusyState),
    #[error("no branch is checked out")]
    Detached,
    #[error("git config names no author")]
    AuthorMissing,
    #[error("the remote refused the credentials")]
    Auth,
    // For a push: the login is known and may not write.
    #[error("the remote does not let this login write")]
    Forbidden,
    #[error("the remote cannot be reached: {0}")]
    Network(String),
    // For a look: the server wants a login that only a program or a key agent could give.
    #[error("there is no login that can be used without asking")]
    NoQuietLogin,
    // For a look: the server answered 403 or 429.
    #[error("the server asks to wait")]
    HeldBack,
    #[error("the sync was stopped")]
    Stopped,
    // Incoming changes to files that a git filter handles. Folium cannot write them.
    #[error("the incoming changes touch {} files with a git filter", paths.len())]
    FilteredFiles { paths: Vec<RepoPath> },
    #[error("the remote history has no version in common with this notebook")]
    UnrelatedHistories,
    #[error("the server has no git repository at this address")]
    NoRepoThere,
    #[error("another program moved the branch")]
    RepoMoved,
    #[error("the folder was not scanned since the last version or merge")]
    NotScanned,
    #[error("the notebook uses a sparse checkout, which Folium does not support")]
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
