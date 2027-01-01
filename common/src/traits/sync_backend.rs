use std::path::Path;

use crate::errors::SyncError;
use crate::structs::sync::backend::{
    Author, ChangeContents, CloneWatch, Credentials, FileHistory, HelperLogin, IncomingChanges,
    LockState, MergeReport, PushResult, PushWatch, RemoteLook, ScanResult, StopFlag,
    VersionContents,
};
use crate::structs::{
    GitIdentity, HiddenGroup, HistoryEntry, NoteVersions, RepoPath, VersionPlace,
};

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

    // As `clone_watched`, with `branch` checked out when the server has it.
    fn clone_branch(
        url: &str,
        root: &Path,
        credentials: Credentials,
        watch: CloneWatch,
        branch: Option<&str>,
    ) -> Result<Self, SyncError>;

    // Takes a finished clone out of its place again. What the clone did not write stays, and a
    // folder that was there before stays too.
    fn take_back_clone(root: &Path, existed: bool) -> Result<(), SyncError>;

    // The name and email that git has on this system, outside any repo. It only reads.
    fn system_identity() -> GitIdentity;

    fn init(root: &Path) -> Result<Self, SyncError>;

    fn set_credentials(&mut self, credentials: Credentials);

    // Fetches and pushes from here on try the given credentials and, over SSH, the key agent.
    // No credential helper is asked for another login.
    fn ask_no_helper(&mut self);

    // What the person typed into Folium. Only a name and email of the repo itself go before it.
    fn set_author(&mut self, author: Option<Author>);

    // Ends the network calls of this backend soon after it is set. A write to the repo that began
    // goes on to its end.
    fn set_stop(&mut self, stop: StopFlag);

    fn lock_state(&self) -> Result<LockState, SyncError>;

    // Writes: it first finishes a merge whose files were not all written.
    fn scan(&mut self) -> Result<ScanResult, SyncError>;

    // Writes. Commits what the last scan saw, so nothing enters a commit that the caller could
    // not check. None when there is nothing to commit. `outside` holds the files that another
    // program changed; the commit names those that it holds.
    fn commit(
        &mut self,
        message: &str,
        device: &str,
        outside: &[String],
    ) -> Result<Option<String>, SyncError>;

    // Writes remote tracking refs only.
    fn fetch(&mut self) -> Result<(), SyncError>;

    // The id of the branch on the server, or None with no remote or no such branch there. It
    // transfers no commit and writes nothing, and it ends in 20 s with a server that is silent.
    // It starts no program and asks no key agent: it has the token, a login in the address, or
    // `kept`. For an SSH remote it gives `NoQuietLogin` and reaches no server.
    fn remote_tip(&mut self, kept: Option<&HelperLogin>) -> Result<Option<String>, SyncError>;

    // What the server at `address` holds. The repo needs no remote for it, and nothing is written.
    // It has the token or, over SSH, the key agent, and it ends in 20 s.
    fn look(&mut self, address: &str) -> Result<RemoteLook, SyncError>;

    // What a credential helper answered to the last fetch of this backend, when that fetch went
    // well.
    fn helper_login(&self) -> Option<HelperLogin>;

    // Where the last fetch or push left that branch, or None before the first. Reads only.
    fn tracked_tip(&self) -> Result<Option<String>, SyncError>;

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
    fn push(&mut self, tip: &str, watch: &PushWatch) -> Result<PushResult, SyncError>;

    fn history(&self, limit: usize) -> Result<Vec<HistoryEntry>, SyncError>;

    // Reads only. `known` is an earlier answer for the same path: while HEAD is the same, only
    // the file on disk is looked at again.
    fn file_history(
        &self,
        path: &RepoPath,
        known: Option<&FileHistory>,
    ) -> Result<FileHistory, SyncError>;

    // Reads only. The newest `limit` versions of one note, also under its earlier names.
    fn versions(&self, path: &RepoPath, limit: usize) -> Result<NoteVersions, SyncError>;

    // Reads only. The version `id` of a note and the one before it, where `path` is the name
    // that the note had then. With `since`, an older version, what is before that one is taken
    // in its place. With no `id`, the file on disk and the newest version.
    fn version_contents(
        &self,
        path: &RepoPath,
        id: Option<&str>,
        since: Option<&VersionPlace>,
    ) -> Result<VersionContents, SyncError>;

    // Reads only. The file that the sync `id` added or changed at `path`, and the version in the
    // first parent. NotFound when the sync holds no such change, also when it deleted the file.
    fn change_contents(&self, id: &str, path: &RepoPath) -> Result<ChangeContents, SyncError>;

    // The bytes of a normal file as a checkout would write them. NotFound for a link, a
    // submodule, a folder and no entry.
    fn file_at(&self, id: &str, path: &RepoPath) -> Result<Vec<u8>, SyncError>;

    // The size of what `blob_at` gives, without reading it. NotFound as there.
    fn blob_size_at(&self, id: &str, path: &RepoPath) -> Result<u64, SyncError>;

    // The bytes that git holds for the normal file at `path` in the sync `id`. It writes nothing,
    // to the disk neither, and it follows no link. None when the file is larger than `limit`,
    // which is seen before it is read. NotFound for a link, a submodule, a folder and no entry.
    fn blob_at(&self, id: &str, path: &RepoPath, limit: u64) -> Result<Option<Vec<u8>>, SyncError>;

    // Markdown and HTML files that an ignore rule hides.
    fn hidden(&self) -> Result<Vec<HiddenGroup>, SyncError>;
}
