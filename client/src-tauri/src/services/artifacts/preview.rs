use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use common::structs::RepoPath;
use parking_lot::Mutex;
use sha2::{Digest, Sha256};
use tauri::http::{Request, Response, StatusCode, header};
use tauri_plugin_curia::curia;

use super::{ArtifactGuard, PreviewRenderer};
use crate::services::files::AtomicFile;

// The library pictures. One picture is kept for each page, until the page file changes.
pub struct PreviewService<R: PreviewRenderer> {
    folder: PathBuf,
    renderer: R,
    taken: bool,
    // One picture is taken at a time.
    taking: tokio::sync::Mutex<()>,
    // The hash of a file, while its time and size stay the same.
    hashes: Mutex<HashMap<PathBuf, (SystemTime, u64, String)>>,
    // Pictures that could not be taken. They are not tried again until the app restarts.
    failed: Mutex<HashSet<String>>,
}

impl<R: PreviewRenderer + 'static> PreviewService<R> {
    // The path of the protocol under which the pictures are. A token of the protocol is never
    // this word.
    const ADDRESS: &str = "/preview/";

    // A renderer has its own limits. This one is for a renderer that never answers.
    const LIMIT: Duration = Duration::from_secs(30);

    // The start of a picture name that tells the repo, and the part that tells the page.
    const REPO_KEY: usize = 16;
    const PAGE_KEY: usize = Self::REPO_KEY + 1 + 64;

    pub fn new(folder: PathBuf, renderer: R, taken: bool) -> Self {
        Self {
            folder,
            renderer,
            taken,
            taking: tokio::sync::Mutex::new(()),
            hashes: Mutex::new(HashMap::new()),
            failed: Mutex::new(HashSet::new()),
        }
    }

    // The address of the picture of the file as it is now, when one is kept. It reads the disk:
    // call it on a blocking thread.
    pub fn cached(&self, repo_id: &str, path: &RepoPath, file: &Path) -> Option<String> {
        let page = Self::page_key(repo_id, path);
        // A page with no picture of any age is not read.
        if self.pictures(&page).is_empty() {
            return None;
        }
        let name = format!("{page}-{}.jpg", self.hash(file)?);
        self.folder.join(&name).is_file().then(|| Self::url(&name))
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
        let _taking = self.taking.lock().await;
        // The disk work is off the async threads; the render is not.
        let service = self.clone();
        let (repo_id, path, file) = (repo_id.to_string(), path.clone(), file.to_path_buf());
        let (kept, page, name) = tokio::task::spawn_blocking(move || {
            let page = Self::page_key(&repo_id, &path);
            let name = format!("{page}-{}.jpg", service.hash(&file)?);
            let kept = service.cached(&repo_id, &path, &file);
            Some((kept, page, name))
        })
        .await
        .ok()
        .flatten()?;
        if kept.is_some() {
            return kept;
        }
        if self.failed.lock().contains(&name) || !self.renderer.ready() {
            return None;
        }
        let taken = tokio::time::timeout(Self::LIMIT, self.renderer.render(url))
            .await
            .unwrap_or_else(|_| Err(anyhow::anyhow!("the renderer did not answer")));
        let kept = match taken {
            Ok(picture) => {
                let (service, name) = (self.clone(), name.clone());
                tokio::task::spawn_blocking(move || service.keep(&page, &name, &picture))
                    .await
                    .unwrap_or_else(|e| Err(e.into()))
            }
            Err(e) => Err(e),
        };
        match kept {
            Ok(()) => Some(Self::url(&name)),
            Err(e) => {
                curia::warn!("a preview was not made", { "error": e.to_string() });
                // In the background a picture can fail that works later.
                if self.renderer.ready() {
                    self.failed.lock().insert(name);
                }
                None
            }
        }
    }

    // Removes the pictures of pages of the repo that are not in `pages`.
    pub fn sweep(&self, repo_id: &str, pages: &[RepoPath]) {
        let kept: HashSet<String> = pages
            .iter()
            .map(|path| Self::page_key(repo_id, path))
            .collect();
        let Ok(entries) = fs::read_dir(&self.folder) else {
            return;
        };
        let start = format!("{}-", Self::repo_key(repo_id));
        for entry in entries.filter_map(Result::ok) {
            let name = entry.file_name().to_string_lossy().into_owned();
            if Self::is_name(&name)
                && name.starts_with(&start)
                && !kept.contains(&name[..Self::PAGE_KEY])
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    // Answers an address of a kept picture. None for every other address.
    pub fn serve(&self, request: &Request<Vec<u8>>) -> Option<Response<Vec<u8>>> {
        let name = request.uri().path().strip_prefix(Self::ADDRESS)?;
        let picture = Self::is_name(name)
            .then(|| fs::read(self.folder.join(name)).ok())
            .flatten();
        let (status, policy, body) = match picture {
            Some(picture) => (StatusCode::OK, ArtifactGuard::FILE_POLICY, picture),
            None => (
                StatusCode::NOT_FOUND,
                ArtifactGuard::REFUSED_POLICY,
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
            (header::CACHE_CONTROL, "no-store"),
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
        for file in older {
            if file != self.folder.join(name) {
                let _ = fs::remove_file(file);
            }
        }
        Ok(())
    }

    fn pictures(&self, page: &str) -> Vec<PathBuf> {
        let Ok(entries) = fs::read_dir(&self.folder) else {
            return Vec::new();
        };
        let start = format!("{page}-");
        entries
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().starts_with(&start))
            .map(|entry| entry.path())
            .collect()
    }

    fn hash(&self, file: &Path) -> Option<String> {
        let metadata = fs::metadata(file).ok()?;
        let stamp = (metadata.modified().ok()?, metadata.len());
        if let Some((time, size, hash)) = self.hashes.lock().get(file)
            && (*time, *size) == stamp
        {
            return Some(hash.clone());
        }
        let mut hash = Sha256::new();
        io::copy(&mut File::open(file).ok()?, &mut hash).ok()?;
        let hash = Self::hex(&hash.finalize());
        self.hashes
            .lock()
            .insert(file.to_path_buf(), (stamp.0, stamp.1, hash.clone()));
        Some(hash)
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
        name.strip_suffix(".jpg").is_some_and(|stem| {
            stem.len() == Self::PAGE_KEY + 1 + 64
                && stem
                    .bytes()
                    .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
        })
    }
}
