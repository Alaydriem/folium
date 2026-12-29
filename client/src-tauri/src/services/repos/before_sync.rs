use std::path::PathBuf;

// How a repo was before it got an address. It has no `Debug`, because it can hold a token.
pub(crate) struct BeforeSync {
    pub root: PathBuf,
    pub config: Vec<u8>,
    pub sync_on: bool,
    pub sync_branch: Option<String>,
    pub token: Option<String>,
}
