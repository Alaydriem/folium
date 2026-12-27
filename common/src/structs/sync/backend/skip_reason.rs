#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SkipReason {
    // A git filter such as LFS or git-crypt applies, and Folium cannot run it.
    Filtered,
    // Another file differs only in letter case or accent form.
    NameCollision,
    // The name cannot be a file on this system.
    BadName,
    Submodule,
    // A folder that is a git repo of its own.
    NestedRepo,
    Symlink,
    // A merge could not write it, for example because another program holds it. It waits.
    NotWritten,
}
