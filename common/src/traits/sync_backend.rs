use std::path::Path;

use crate::errors::SyncError;
use crate::structs::sync::backend::{
    Author, CloneWatch, Credentials, FileHistory, IncomingChanges, LockState, MergeReport,
    PushResult, ScanResult, StopFlag,
};
use crate::structs::{GitIdentity, HiddenGroup, HistoryEntry, RepoPath};

// Every call blocks. A caller on an async runtime puts it on a blocking thread.
//
// The methods marked "Writes" change the repo. The caller holds the repo's write lock around
// them; no method takes that lock itself.
pub trait SyncBackend: Sized {
    fn open(root: &Path) -> Result<Self, SyncError>;

    // `root` is absent or an empty folder.
    fn clone_to(url: &str, root: &Path, credentials: Credentials) -> Result<Self, SyncError> {
        Self::clone_watched(url, root, credentials, CloneWatch::silent())
    }

    // As `clone_to`. A clone that `watch` stops ends with `Stopped` and leaves no folder that it
    // made.
    fn clone_watched(
        url: &str,
        root: &Path,
        credentials: Credentials,
        watch: CloneWatch,
    ) -> Result<Self, SyncError>;

    // Takes a finished clone out of its place again. What the clone did not write stays, and a
    // folder that was there before stays too.
    fn take_back_clone(root: &Path, existed: bool) -> Result<(), SyncError>;

    // The name and email that git has on this system, outside any repo. It only reads.
    fn system_identity() -> GitIdentity;

    fn init(root: &Path) -> Result<Self, SyncError>;

    fn set_credentials(&mut self, credentials: Credentials);

    // What the person typed into Folium. Only a name and email of the repo itself go before it.
    fn set_author(&mut self, author: Option<Author>);

    // Ends the network calls of this backend soon after it is set. A write to the repo that began
    // goes on to its end.
    fn set_stop(&mut self, stop: StopFlag);

    fn lock_state(&self) -> Result<LockState, SyncError>;

    // Writes: it first finishes a merge whose files were not all written.
    fn scan(&mut self) -> Result<ScanResult, SyncError>;

    // Writes. Commits what the last scan saw, so nothing enters a commit that the caller could
    // not check. None when there is nothing to commit.
    fn commit(&mut self, message: &str, device: &str) -> Result<Option<String>, SyncError>;

    // Writes remote tracking refs only.
    fn fetch(&mut self) -> Result<(), SyncError>;

    // What the last fetch would bring in.
    fn incoming(&self) -> Result<IncomingChanges, SyncError>;

    // What a push would send: what HEAD changes since its merge base with the tracking ref.
    // It holds deletions that any program committed. Empty with no remote or no commit; with
    // no tracking ref, `first_push` is set. Reads only.
    fn outgoing(&self) -> Result<IncomingChanges, SyncError>;

    // Writes. Merges `tip`, the commit that `incoming` read, and no later one.
    fn merge(&mut self, device: &str, tip: &str) -> Result<MergeReport, SyncError>;

    // Writes the upstream setting when the branch has none. It never forces.
    // It sends `tip`, the commit that `outgoing` checked, and no later one.
    fn push(&mut self, tip: &str) -> Result<PushResult, SyncError>;

    fn history(&self, limit: usize) -> Result<Vec<HistoryEntry>, SyncError>;

    // Reads only. `known` is an earlier answer for the same path: while HEAD is the same, only
    // the file on disk is looked at again.
    fn file_history(
        &self,
        path: &RepoPath,
        known: Option<&FileHistory>,
    ) -> Result<FileHistory, SyncError>;

    // The bytes as a checkout would write them.
    fn file_at(&self, id: &str, path: &RepoPath) -> Result<Vec<u8>, SyncError>;

    // Markdown and HTML files that an ignore rule hides.
    fn hidden(&self) -> Result<Vec<HiddenGroup>, SyncError>;
}
