use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use common::errors::RendererLost;
use common::structs::{EntryKind, RepoPath, VersionPlace};
use parking_lot::Mutex;
use sha2::{Digest, Sha256};
use tauri::http::{Request, Response, StatusCode, header};
use tauri_plugin_curia::curia;
use tokio::sync::watch;

use super::asking::Asking;
use super::{ArtifactGuard, PreviewRenderer};
use crate::services::files::{AtomicFile, TreeBuilder};

// The library pictures. One picture is kept for each page and each large picture file, until
// the file's time or length changes. A few pictures of old pages are kept beside them.
pub struct PreviewService<R: PreviewRenderer> {
    folder: PathBuf,
    renderer: R,
    taken: bool,
    // One picture is taken at a time.
    taking: tokio::sync::Mutex<()>,
    // Pictures that could not be taken. They are not tried again until the app restarts.
    failed: Mutex<HashSet<String>>,
    // The pictures that were kept since the app started.
    made: Mutex<HashSet<String>>,
    // How often the renderer of a picture was lost since it last worked.
    lost: Mutex<HashMap<String, u32>>,
    // How many pictures a list waits for.
    asks: watch::Sender<usize>,
    // How often the folder of the pictures was read, for the tests of what a list costs.
    reads: AtomicUsize,
}

impl<R: PreviewRenderer + 'static> PreviewService<R> {
    // The path of the protocol under which the pictures are. A token of the protocol is never
    // this word.
    const ADDRESS: &str = "/preview/";

    // A picture file up to this size is shown as it is.
    const LARGE: u64 = 200 * 1024;

    // The way pictures are made. A new number makes every kept picture be taken again.
    const MADE: u32 = 2;

    // A renderer has its own limits. This one is for a renderer that never answers.
    const LIMIT: Duration = Duration::from_secs(30);

    // A page that loses its renderer this often can be the cause, so it is given up.
    const LOSSES: u32 = 3;

    // What marks the name of a picture of an old page. The letters are in no name of a picture
    // of a page of now.
    const PAST: &str = "-past-";

    // How many pictures of old pages are kept.
    const PAST_KEPT: usize = 40;

    // The start of a picture name that tells the repo, and the part that tells the page.
    const REPO_KEY: usize = 16;
    const PAGE_KEY: usize = Self::REPO_KEY + 1 + 64;

    pub fn new(folder: PathBuf, renderer: R, taken: bool) -> Self {
        Self {
            folder,
            renderer,
            taken,
            taking: tokio::sync::Mutex::new(()),
            failed: Mutex::new(HashSet::new()),
            made: Mutex::new(HashSet::new()),
            lost: Mutex::new(HashMap::new()),
            asks: watch::Sender::new(0),
            reads: AtomicUsize::new(0),
        }
    }

    // The address of the picture of the file as it is now, when one is kept. It reads the disk:
    // call it on a blocking thread.
    pub fn cached(&self, repo_id: &str, path: &RepoPath, file: &Path) -> Option<String> {
        let name = Self::current(&Self::page_key(repo_id, path), file)?;
        self.folder.join(&name).is_file().then(|| Self::url(&name))
    }

    // What a list asks for. It goes before the pictures that are made ahead.
    pub async fn ask(
        self: &Arc<Self>,
        repo_id: &str,
        path: &RepoPath,
        file: &Path,
        url: &str,
    ) -> Option<String> {
        // Counted until it is answered or given up by the one who asked.
        let _asking = Asking::new(&self.asks);
        self.preview(repo_id, path, file, url).await
    }

    // Returns when no list has asked for a picture for the time of `gap`.
    pub async fn quiet(&self, gap: Duration) {
        let mut asks = self.asks.subscribe();
        // The sender is a field, so the wait cannot lose it.
        while asks.wait_for(|count| *count == 0).await.is_ok() {
            if tokio::time::timeout(gap, asks.changed()).await.is_err() {
                return;
            }
        }
    }

    // Whether this platform takes pictures.
    pub fn takes(&self) -> bool {
        self.taken
    }

    // Whether a picture can be taken now: the app is on the screen.
    pub fn ready(&self) -> bool {
        self.renderer.ready()
    }

    // Whether the file as it is now has no picture and one is worth taking before a list asks.
    // It reads the disk: call it on a blocking thread.
    pub fn missing(&self, repo_id: &str, path: &RepoPath, file: &Path) -> bool {
        if !self.taken {
            return false;
        }
        Self::current(&Self::page_key(repo_id, path), file).is_some_and(|name| {
            !self.folder.join(&name).is_file()
                && !self.failed.lock().contains(&name)
                && !self.made.lock().contains(&name)
        })
    }

    // Whether a picture that was made is gone, as when the system needs the space. Only a list
    // that asks makes it again. It reads the disk: call it on a blocking thread.
    pub fn removed(&self, repo_id: &str, path: &RepoPath, file: &Path) -> bool {
        Self::current(&Self::page_key(repo_id, path), file).is_some_and(|name| {
            self.made.lock().contains(&name) && !self.folder.join(&name).is_file()
        })
    }

    // The same, and takes the picture first when there is none. `url` is the address of the
    // page. None on a failure, and on a platform that takes none.
    pub async fn preview(
        self: &Arc<Self>,
        repo_id: &str,
        path: &RepoPath,
        file: &Path,
        url: &str,
    ) -> Option<String> {
        if !self.taken {
            return None;
        }
        // A kept picture waits for no other one.
        let (_, name) = self.look(repo_id, path, file).await?;
        if self.folder.join(&name).is_file() {
            return Some(Self::url(&name));
        }
        let _taking = self.taking.lock().await;
        // The one before may have made it, and the file may have changed.
        let (page, name) = self.look(repo_id, path, file).await?;
        if self.folder.join(&name).is_file() {
            return Some(Self::url(&name));
        }
        if self.failed.lock().contains(&name) || !self.renderer.ready() {
            return None;
        }
        // The page of one picture loads whatever the file holds, so the file is checked here.
        if TreeBuilder::kind(path.as_str()) == EntryKind::Image {
            let file = file.to_path_buf();
            let picture = tokio::task::spawn_blocking(move || Self::starts_as_picture(&file))
                .await
                .unwrap_or(false);
            if !picture {
                self.failed.lock().insert(name);
                return None;
            }
        }
        let kept = match self.shot(url).await {
            Ok(picture) => {
                let (service, name) = (self.clone(), name.clone());
                let file = file.to_path_buf();
                tokio::task::spawn_blocking(move || {
                    // A picture of a file that changed in the meantime is not kept.
                    if Self::current(&page, &file).as_ref() != Some(&name) {
                        return Ok(false);
                    }
                    service.keep(&page, &name, &picture).map(|()| true)
                })
                .await
                .unwrap_or_else(|e| Err(e.into()))
            }
            Err(e) => Err(e),
        };
        self.settle(name, kept)
    }

    // The picture of a page as one sync holds it, taken now when none is kept. `url` is the
    // address of that page. None on a failure, and on a platform that takes none.
    pub async fn past(
        self: &Arc<Self>,
        repo_id: &str,
        place: &VersionPlace,
        url: &str,
    ) -> Option<String> {
        if !self.taken {
            return None;
        }
        let name = Self::past_name(repo_id, place);
        if self.used(&name).await {
            return Some(Self::url(&name));
        }
        let mut asks = self.asks.subscribe();
        // What a list asks for goes first, also when it came while this one waited its turn.
        let _taking = loop {
            // The sender is a field, so the wait cannot fail.
            let _ = asks.wait_for(|count| *count == 0).await;
            let taking = self.taking.lock().await;
            if *self.asks.borrow() == 0 {
                break taking;
            }
        };
        if self.used(&name).await {
            return Some(Self::url(&name));
        }
        if self.failed.lock().contains(&name) || !self.renderer.ready() {
            return None;
        }
        let kept = match self.shot(url).await {
            Ok(picture) => {
                let (service, name) = (self.clone(), name.clone());
                tokio::task::spawn_blocking(move || {
                    service.keep_past(&name, &picture).map(|()| true)
                })
                .await
                .unwrap_or_else(|e| Err(e.into()))
            }
            Err(e) => Err(e),
        };
        self.settle(name, kept)
    }

    async fn shot(&self, url: &str) -> Result<Vec<u8>, anyhow::Error> {
        tokio::time::timeout(Self::LIMIT, self.renderer.render(url))
            .await
            .unwrap_or_else(|_| Err(anyhow::anyhow!("the renderer did not answer")))
    }

    // The address of the picture that was kept, or the note that it failed.
    fn settle(&self, name: String, kept: Result<bool, anyhow::Error>) -> Option<String> {
        match kept {
            Ok(kept) => {
                self.lost.lock().remove(&name);
                kept.then(|| Self::url(&name))
            }
            Err(e) => {
                curia::warn!("a preview was not made", { "error": e.to_string() });
                // In the background a picture can fail that works later. So can one whose
                // renderer was ended, but not for ever.
                if self.renderer.ready() && (!e.is::<RendererLost>() || self.lost_too_often(&name))
                {
                    self.failed.lock().insert(name);
                }
                None
            }
        }
    }

    // Whether the picture of an old page is kept. A kept one counts as used now.
    async fn used(&self, name: &str) -> bool {
        let file = self.folder.join(name);
        tokio::task::spawn_blocking(move || {
            if !file.is_file() {
                return false;
            }
            // The time of the file is the time of its last use. A failure only makes it go
            // sooner.
            if let Ok(open) = File::options().write(true).open(&file) {
                let _ = open.set_modified(SystemTime::now());
            }
            true
        })
        .await
        .unwrap_or(false)
    }

    // Writes the picture of an old page, and removes those used longest ago.
    fn keep_past(&self, name: &str, picture: &[u8]) -> Result<(), anyhow::Error> {
        fs::create_dir_all(&self.folder)?;
        let new = self.folder.join(name);
        AtomicFile::write(&new, picture)?;
        let mut others: Vec<(SystemTime, PathBuf)> = self
            .entries()?
            .filter_map(Result::ok)
            .filter(|entry| Self::is_past(&entry.file_name().to_string_lossy()))
            .filter(|entry| entry.path() != new)
            .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
            .collect();
        others.sort_by_key(|(used, _)| Reverse(*used));
        for (_, file) in others.into_iter().skip(Self::PAST_KEPT - 1) {
            let _ = fs::remove_file(file);
        }
        Ok(())
    }

    // Removes every picture of a notebook that is gone.
    pub fn remove(&self, repo_id: &str) {
        self.sweep(repo_id, &[]);
        let Ok(entries) = self.entries() else {
            return;
        };
        let start = format!("{}{}", Self::repo_key(repo_id), Self::PAST);
        for entry in entries.filter_map(Result::ok) {
            let name = entry.file_name().to_string_lossy().into_owned();
            if Self::is_past(&name) && name.starts_with(&start) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    // A sync never changes, so the id and the path name the picture for good.
    fn past_name(repo_id: &str, place: &VersionPlace) -> String {
        let mut hash = Sha256::new();
        hash.update(repo_id.as_bytes());
        hash.update([0]);
        hash.update(place.id.as_bytes());
        hash.update([0]);
        hash.update(place.path.as_bytes());
        hash.update(Self::MADE.to_le_bytes());
        format!(
            "{}{}{}.jpg",
            Self::repo_key(repo_id),
            Self::PAST,
            Self::hex(&hash.finalize())
        )
    }

    // The key of the page and the name of its picture as the file is now.
    async fn look(&self, repo_id: &str, path: &RepoPath, file: &Path) -> Option<(String, String)> {
        let page = Self::page_key(repo_id, path);
        let file = file.to_path_buf();
        tokio::task::spawn_blocking(move || {
            let name = Self::current(&page, &file)?;
            Some((page, name))
        })
        .await
        .ok()
        .flatten()
    }

    // Counts one more loss of the renderer for this picture.
    fn lost_too_often(&self, name: &str) -> bool {
        let mut lost = self.lost.lock();
        let count = lost.entry(name.to_string()).or_default();
        *count += 1;
        *count >= Self::LOSSES
    }

    // What a list shows for a picture file, and whether its card waits for a small copy. `own`
    // is the address of the file itself, which only a file with no copy to make is shown by. No
    // file is opened. It reads the disk: call it on a blocking thread.
    pub fn shown(
        &self,
        repo_id: &str,
        path: &RepoPath,
        file: &Path,
        own: Option<String>,
    ) -> (Option<String>, bool) {
        if !self.copies(file) {
            return (own, false);
        }
        let Some(name) = Self::current(&Self::page_key(repo_id, path), file) else {
            return (None, false);
        };
        if self.folder.join(&name).is_file() {
            return (Some(Self::url(&name)), false);
        }
        let failed = self.failed.lock().contains(&name);
        (None, !failed)
    }

    // Whether a picture of the file as it is now was tried and will not be tried again. It reads
    // the disk: call it on a blocking thread.
    pub fn gave_up(&self, repo_id: &str, path: &RepoPath, file: &Path) -> bool {
        Self::current(&Self::page_key(repo_id, path), file)
            .is_some_and(|name| self.failed.lock().contains(&name))
    }

    // Whether a picture is kept for this file: a page, or a picture file that gets a copy. It
    // reads the disk: call it on a blocking thread.
    pub fn pictured(&self, kind: EntryKind, file: &Path) -> bool {
        match kind {
            EntryKind::Artifact => true,
            EntryKind::Image => self.copies(file),
            _ => false,
        }
    }

    fn copies(&self, file: &Path) -> bool {
        self.taken && fs::metadata(file).is_ok_and(|metadata| metadata.len() > Self::LARGE)
    }

    // A file that is no picture would give an empty copy that looks like a good one.
    fn starts_as_picture(file: &Path) -> bool {
        let mut head = Vec::new();
        let read = File::open(file).and_then(|open| open.take(1024).read_to_end(&mut head));
        if read.is_err() {
            return false;
        }
        let svg = file
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("svg"));
        if svg {
            let text = head.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&head);
            return text.trim_ascii_start().starts_with(b"<");
        }
        let starts: [&[u8]; 5] = [b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"BM", b"\0\0\x01\0"];
        starts.iter().any(|start| head.starts_with(start))
            || (head.starts_with(b"RIFF") && head.get(8..12) == Some(b"WEBP"))
            || head.get(4..8) == Some(b"ftyp")
    }

    // Removes the pictures of pages of the repo that are not in `pages`.
    pub fn sweep(&self, repo_id: &str, pages: &[RepoPath]) {
        let kept: HashSet<String> = pages
            .iter()
            .map(|path| Self::page_key(repo_id, path))
            .collect();
        let Ok(entries) = self.entries() else {
            return;
        };
        let start = format!("{}-", Self::repo_key(repo_id));
        for entry in entries.filter_map(Result::ok) {
            let name = entry.file_name().to_string_lossy().into_owned();
            if Self::is_name(&name)
                && !Self::is_past(&name)
                && name.starts_with(&start)
                && !kept.contains(&name[..Self::PAGE_KEY])
            {
                let _ = fs::remove_file(entry.path());
                // A page that comes back gets its picture ahead again.
                self.made.lock().remove(&name);
            }
        }
    }

    // Answers an address of a kept picture. None for every other address.
    pub fn serve(&self, request: &Request<Vec<u8>>) -> Option<Response<Vec<u8>>> {
        let name = request.uri().path().strip_prefix(Self::ADDRESS)?;
        let picture = Self::is_name(name)
            .then(|| fs::read(self.folder.join(name)).ok())
            .flatten();
        // The name holds the hash of the file, so what one address gives never changes.
        let (status, policy, cache, body) = match picture {
            Some(picture) => (
                StatusCode::OK,
                ArtifactGuard::FILE_POLICY,
                "max-age=31536000, immutable",
                picture,
            ),
            None => (
                StatusCode::NOT_FOUND,
                ArtifactGuard::REFUSED_POLICY,
                "no-store",
                Vec::new(),
            ),
        };
        let mut response = Response::new(body);
        *response.status_mut() = status;
        let headers = response.headers_mut();
        for (name, value) in [
            (header::CONTENT_TYPE, "image/jpeg"),
            (header::CONTENT_SECURITY_POLICY, policy),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::CACHE_CONTROL, cache),
        ] {
            headers.insert(name, header::HeaderValue::from_static(value));
        }
        Some(response)
    }

    // Writes the picture and removes the older ones of the page.
    fn keep(&self, page: &str, name: &str, picture: &[u8]) -> Result<(), anyhow::Error> {
        fs::create_dir_all(&self.folder)?;
        let older = self.pictures(page);
        AtomicFile::write(&self.folder.join(name), picture)?;
        self.made.lock().insert(name.to_string());
        for file in older {
            if file != self.folder.join(name) {
                let _ = fs::remove_file(file);
            }
        }
        Ok(())
    }

    #[doc(hidden)]
    pub fn folder_reads(&self) -> usize {
        self.reads.load(Ordering::Relaxed)
    }

    // The one place that reads the folder of the pictures.
    fn entries(&self) -> io::Result<fs::ReadDir> {
        self.reads.fetch_add(1, Ordering::Relaxed);
        fs::read_dir(&self.folder)
    }

    fn pictures(&self, page: &str) -> Vec<PathBuf> {
        let Ok(entries) = self.entries() else {
            return Vec::new();
        };
        let start = format!("{page}-");
        entries
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().starts_with(&start))
            .map(|entry| entry.path())
            .collect()
    }

    // The name of the picture of a page as its file is now, from the time and the length of the
    // file. The file is not read.
    fn current(page: &str, file: &Path) -> Option<String> {
        let metadata = fs::metadata(file).ok()?;
        let modified = metadata.modified().ok()?;
        let since = modified.duration_since(UNIX_EPOCH).unwrap_or_default();
        let mut hash = Sha256::new();
        hash.update(since.as_nanos().to_le_bytes());
        hash.update(metadata.len().to_le_bytes());
        hash.update(Self::MADE.to_le_bytes());
        Some(Self::name(page, &Self::hex(&hash.finalize())))
    }

    fn page_key(repo_id: &str, path: &RepoPath) -> String {
        let mut hash = Sha256::new();
        hash.update(repo_id.as_bytes());
        hash.update([0]);
        hash.update(path.as_str().as_bytes());
        format!(
            "{}-{}",
            Self::repo_key(repo_id),
            Self::hex(&hash.finalize())
        )
    }

    // The picture of a page whose file has this stamp.
    fn name(page: &str, stamp: &str) -> String {
        format!("{page}-{stamp}.jpg")
    }

    fn repo_key(repo_id: &str) -> String {
        let mut key = Self::hex(&Sha256::digest(repo_id.as_bytes()));
        key.truncate(Self::REPO_KEY);
        key
    }

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    fn url(name: &str) -> String {
        format!("{}{}{name}", ArtifactGuard::origin(), Self::ADDRESS)
    }

    // Only a name that `url` can give, so an address never names another file.
    fn is_name(name: &str) -> bool {
        Self::is_past(name)
            || name.strip_suffix(".jpg").is_some_and(|stem| {
                stem.len() == Self::PAGE_KEY + 1 + 64
                    && stem
                        .bytes()
                        .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
            })
    }

    fn is_past(name: &str) -> bool {
        let hex = |part: &str, length: usize| {
            part.len() == length && part.bytes().all(|byte| byte.is_ascii_hexdigit())
        };
        name.strip_suffix(".jpg")
            .and_then(|stem| stem.split_once(Self::PAST))
            .is_some_and(|(repo, picture)| hex(repo, Self::REPO_KEY) && hex(picture, 64))
    }
}
