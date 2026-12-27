// What the commits below HEAD say about one file.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct FileHistory {
    // The commit of HEAD that this was read at.
    pub tip: Option<String>,
    // The first commit with the file, also under an older name. None when it is not known.
    pub first_ms: Option<u64>,
    // The last commit that changed the file.
    pub last_ms: Option<u64>,
    // The file on disk differs from HEAD, or HEAD does not have it.
    pub dirty: bool,
}
