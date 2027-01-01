use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use common::response::ArtifactAccess;
use common::structs::{RepoPath, VersionPlace};
use parking_lot::Mutex;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use tauri::http::{Method, Request, Response, StatusCode, header};
use uuid::Uuid;

use super::past_files::PastFiles;
use super::{ArtifactGrant, ArtifactGuard, ArtifactKind};
use crate::services::files::{NoteFolder, PathGuard};
use crate::services::outside::{OutsideBoard, TrustedFolders};
use crate::services::repos::RepoService;

// Serves the artifact protocol. An address holds a random token in place of the repo and the
// folder, so a page cannot write an address for anything that was not given to it, and `..` in a
// page cannot climb above its folder.
pub struct ArtifactProtocol {
    repos: Arc<RepoService>,
    // The window keeps its network block, so no page is opened to the network.
    held: AtomicBool,
    grants: Mutex<HashMap<String, ArtifactGrant>>,
}

impl ArtifactProtocol {
    const SIZE_LIMIT: u64 = 256 * 1024 * 1024;

    // The name of the page from which the copy of a picture is taken. It is no image name, so it
    // never hides a picture.
    pub(crate) const COPY_PAGE: &str = "folium-copy.html";

    const TOKENS: &str = include_str!("../../../../src/css/look.css");

    // What stays as it is in one part of an address.
    const PART: &AsciiSet = &NON_ALPHANUMERIC
        .remove(b'-')
        .remove(b'_')
        .remove(b'.')
        .remove(b'~');

    pub fn new(repos: Arc<RepoService>) -> Self {
        Self {
            repos,
            held: AtomicBool::new(false),
            grants: Mutex::new(HashMap::new()),
        }
    }

    pub fn new_shared(repos: Arc<RepoService>) -> Arc<Self> {
        Arc::new(Self::new(repos))
    }

    // For a window whose block cannot change while it lives.
    pub fn hold(&self, held: bool) {
        self.held.store(held, Ordering::SeqCst);
    }

    // The address of an HTML file as a page that can load the files around it.
    pub fn page_url(&self, repo_id: &str, path: &RepoPath) -> Result<String, anyhow::Error> {
        self.folder_url(repo_id, path, false)
    }

    // What the app needs to show a page. `restart` is for the window to say. Reads the disk:
    // call it on a blocking thread.
    pub fn access(&self, repo_id: &str, path: &RepoPath) -> Result<ArtifactAccess, anyhow::Error> {
        let url = self.page_url(repo_id, path)?;
        let page = PathGuard::new(self.repos.place(repo_id)?)?.entry(path)?;
        if !page.is_file() {
            anyhow::bail!("the page is not there");
        }
        let ask = OutsideBoard::is_outside(repo_id)
            && !TrustedFolders::holds(&self.repos.trusted_folders(), &page);
        Ok(ArtifactAccess {
            url,
            external: self.repos.external_content(),
            restart: false,
            ask,
        })
    }

    // What the app needs to show a page as one sync of a notebook holds it. `restart` is for the
    // window to say. Reads the disk: call it on a blocking thread.
    pub fn past_access(
        &self,
        repo_id: &str,
        place: &VersionPlace,
    ) -> Result<ArtifactAccess, anyhow::Error> {
        let (url, fits) = self.past_url(repo_id, place, false)?;
        if !fits {
            anyhow::bail!("the page is too large to open");
        }
        Ok(ArtifactAccess {
            url,
            external: self.repos.external_content(),
            restart: false,
            ask: false,
        })
    }

    // The address of an old page for its picture, which never loads external content. None for a
    // page that is too large to give. Reads the disk: call it on a blocking thread.
    pub fn past_preview_url(
        &self,
        repo_id: &str,
        place: &VersionPlace,
    ) -> Result<Option<String>, anyhow::Error> {
        let (url, fits) = self.past_url(repo_id, place, true)?;
        Ok(fits.then_some(url))
    }

    // The address, and whether the page itself is small enough to be given.
    fn past_url(
        &self,
        repo_id: &str,
        place: &VersionPlace,
        closed: bool,
    ) -> Result<(String, bool), anyhow::Error> {
        let path = RepoPath::new(&place.path)?;
        Self::check_page(&path)?;
        // Only a notebook has syncs, so an outside place gets no address.
        let root = self.repos.root(repo_id)?;
        let fits = PastFiles::open(&root)?.fits(&place.id, &path)?;
        let token = self.token(ArtifactGrant::Past {
            repo_id: repo_id.to_string(),
            id: place.id.clone(),
            folder: path.parent(),
            closed,
        });
        Ok((Self::url(&token, path.file_name()), fits))
    }

    // The address of a page for its library picture, which never loads external content.
    pub fn preview_url(&self, repo_id: &str, path: &RepoPath) -> Result<String, anyhow::Error> {
        self.folder_url(repo_id, path, true)
    }

    fn folder_url(
        &self,
        repo_id: &str,
        path: &RepoPath,
        closed: bool,
    ) -> Result<String, anyhow::Error> {
        Self::check_page(path)?;
        // A page reads the files below its folder, so it must not reach all of these.
        if OutsideBoard::is_outside(repo_id)
            && self.repos.outside().is_wide(&self.repos.place(repo_id)?)
        {
            anyhow::bail!("A page cannot load from the home folder or a whole drive");
        }
        let token = self.token(ArtifactGrant::Folder {
            repo_id: repo_id.to_string(),
            folder: path.parent(),
            closed,
        });
        Ok(Self::url(&token, path.file_name()))
    }

    // The address at which the app can show one image of the repo.
    pub fn file_url(&self, repo_id: &str, path: &RepoPath) -> Result<String, anyhow::Error> {
        Self::check_image(path)?;
        let token = self.token(ArtifactGrant::File {
            repo_id: repo_id.to_string(),
            path: path.clone(),
        });
        Ok(Self::url(&token, path.file_name()))
    }

    // The address of a page of our own that shows one picture, from which its small copy is
    // taken.
    pub fn copy_url(&self, repo_id: &str, path: &RepoPath) -> Result<String, anyhow::Error> {
        Self::check_image(path)?;
        let token = self.token(ArtifactGrant::Copy {
            repo_id: repo_id.to_string(),
            path: path.clone(),
        });
        Ok(Self::url(&token, Self::COPY_PAGE))
    }

    fn check_page(path: &RepoPath) -> Result<(), anyhow::Error> {
        if path.as_str().split('/').any(|part| part.starts_with('.')) {
            anyhow::bail!("a page in a hidden folder does not run");
        }
        if !matches!(
            ArtifactKind::of(path.file_name()),
            Some((ArtifactKind::Page, _))
        ) {
            anyhow::bail!("the file is not a page");
        }
        Ok(())
    }

    fn check_image(path: &RepoPath) -> Result<(), anyhow::Error> {
        if !matches!(
            ArtifactKind::of(path.file_name()),
            Some((ArtifactKind::Image, _))
        ) {
            anyhow::bail!("the file is not an image");
        }
        Ok(())
    }

    // Reads the disk: call it on a blocking thread.
    pub fn serve(&self, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
        if request.method() != Method::GET && request.method() != Method::HEAD {
            return Self::refused(StatusCode::METHOD_NOT_ALLOWED);
        }
        self.answer(request.uri().path())
            .unwrap_or_else(|| Self::refused(StatusCode::NOT_FOUND))
    }

    fn answer(&self, address: &str) -> Option<Response<Vec<u8>>> {
        let (token, rest) = address.strip_prefix('/')?.split_once('/')?;
        let grant = self.grants.lock().get(token).cloned()?;
        let parts = Self::parts(rest)?;
        match grant {
            ArtifactGrant::Folder {
                repo_id,
                folder,
                closed,
            } => {
                let (file, name) = self.below(&repo_id, folder.as_ref(), &parts)?;
                Some(Self::send(&file, &name, &self.page_policy(token, closed)))
            }
            ArtifactGrant::Past {
                repo_id,
                id,
                folder,
                closed,
            } => self.past(
                &repo_id,
                &id,
                folder.as_ref(),
                &parts,
                &self.page_policy(token, closed),
            ),
            ArtifactGrant::File { repo_id, path } => self.image(&repo_id, path, &parts),
            ArtifactGrant::Copy { repo_id, path } => {
                if parts == [Self::COPY_PAGE] {
                    return Some(Self::copy_page(&Self::url(token, path.file_name())));
                }
                self.image(&repo_id, path, &parts)
            }
        }
    }

    // The policy of a page and of its files, which follows the setting of now.
    fn page_policy(&self, token: &str, closed: bool) -> String {
        ArtifactGuard::page_policy(
            &format!("{}/{token}/", ArtifactGuard::origin()),
            !closed && !self.held.load(Ordering::SeqCst) && self.repos.external_content(),
        )
    }

    // A file of an old page, by the same rules for names as a file of a page of now.
    fn past(
        &self,
        repo_id: &str,
        id: &str,
        folder: Option<&RepoPath>,
        parts: &[String],
        policy: &str,
    ) -> Option<Response<Vec<u8>>> {
        if parts.iter().any(|part| part.starts_with('.')) {
            return None;
        }
        let relative = parts.join("/");
        let path = match folder {
            Some(folder) => {
                RepoPath::new(&format!("{folder}/{relative}", folder = folder.as_str()))
            }
            None => RepoPath::new(&relative),
        }
        .ok()?;
        let (kind, mime) = ArtifactKind::of(path.file_name())?;
        let root = self.repos.root(repo_id).ok()?;
        Some(match PastFiles::open(&root).ok()?.file(id, &path).ok()? {
            Some(body) => Self::given(kind, mime, policy, body),
            None => Self::refused(StatusCode::PAYLOAD_TOO_LARGE),
        })
    }

    // The one image of a grant, under its own name only.
    fn image(&self, repo_id: &str, path: RepoPath, parts: &[String]) -> Option<Response<Vec<u8>>> {
        if parts != [path.file_name()] {
            return None;
        }
        let (file, name) = self.one(repo_id, path)?;
        Some(Self::send(&file, &name, ArtifactGuard::FILE_POLICY))
    }

    // The whole picture, as large as the page holds it, in the middle. It is decoded before
    // the frame that shows it, so no renderer can take a frame without it.
    fn copy_page(picture: &str) -> Response<Vec<u8>> {
        // The color of the card, where a picture lets it through.
        let behind = Self::TOKENS
            .split_once("--color-lift:")
            .and_then(|(_, rest)| rest.split_once(';'))
            .map_or("transparent", |(color, _)| color.trim());
        let body = format!(
            "<!doctype html><meta charset=\"utf-8\"><style>\
             html,body{{margin:0;width:100%;height:100%;overflow:hidden;background:{behind}}}\
             img{{display:block;width:100%;height:100%;object-fit:contain;object-position:center}}\
             </style><img src=\"{picture}\" alt=\"\" decoding=\"sync\">"
        );
        let policy = ArtifactGuard::copy_policy(picture);
        let mut response = Self::response(StatusCode::OK, &policy, body.into_bytes());
        response.headers_mut().insert(
            header::CONTENT_TYPE,
            header::HeaderValue::from_static("text/html; charset=utf-8"),
        );
        response
    }

    // The decoded parts of an address. A part cannot hold a separator of its own.
    fn parts(rest: &str) -> Option<Vec<String>> {
        rest.split('/')
            .map(|part| {
                let decoded = percent_decode_str(part).decode_utf8().ok()?;
                (!decoded.contains(['/', '\\'])).then(|| decoded.into_owned())
            })
            .collect()
    }

    // A file of an artifact. A link is judged by the file that it leads to.
    fn below(
        &self,
        repo_id: &str,
        folder: Option<&RepoPath>,
        parts: &[String],
    ) -> Option<(PathBuf, String)> {
        if parts.iter().any(|part| part.starts_with('.')) {
            return None;
        }
        let relative = parts.join("/");
        let path = match folder {
            Some(folder) => {
                RepoPath::new(&format!("{folder}/{relative}", folder = folder.as_str()))
            }
            None => RepoPath::new(&relative),
        }
        .ok()?;
        let root = self.repos.place(repo_id).ok()?;
        let base = match folder {
            Some(folder) => self.absolute(repo_id, folder.clone())?,
            None => root.clone(),
        };
        let base = fs::canonicalize(base).ok()?;
        let file = fs::canonicalize(self.absolute(repo_id, path)?).ok()?;
        let inside = file.strip_prefix(&base).ok()?;
        // The folder can itself be a link, so its real place counts too.
        let from_root = base.strip_prefix(fs::canonicalize(root).ok()?).ok()?;
        if Self::hidden(from_root) || Self::hidden(inside) {
            return None;
        }
        let name = file.file_name()?.to_str()?.to_string();
        Some((file, name))
    }

    fn one(&self, repo_id: &str, path: RepoPath) -> Option<(PathBuf, String)> {
        let file = fs::canonicalize(self.absolute(repo_id, path)?).ok()?;
        if OutsideBoard::is_outside(repo_id) && !self.shown(repo_id, &file) {
            return None;
        }
        let name = file.file_name()?.to_str()?.to_string();
        matches!(ArtifactKind::of(&name), Some((ArtifactKind::Image, _))).then_some((file, name))
    }

    // Outside a notebook a picture comes from no folder with a dot in front, except the one of
    // the attachments.
    fn shown(&self, repo_id: &str, file: &Path) -> bool {
        let Some(root) = self.repos.place(repo_id).ok() else {
            return false;
        };
        let Ok(root) = fs::canonicalize(root) else {
            return false;
        };
        let Some(folder) = file.strip_prefix(root).ok().and_then(Path::parent) else {
            return false;
        };
        folder.components().all(|part| {
            let name = part.as_os_str().to_string_lossy();
            !name.starts_with('.') || name.eq_ignore_ascii_case(NoteFolder::ATTACHMENTS)
        })
    }

    fn hidden(path: &Path) -> bool {
        path.components().any(|part| {
            matches!(part, Component::Normal(name) if name.to_string_lossy().starts_with('.'))
        })
    }

    // Refuses a link that leaves the repo. It takes no second thread: a request that waits for
    // one while every thread holds a request never ends.
    fn absolute(&self, repo_id: &str, path: RepoPath) -> Option<PathBuf> {
        let root = self.repos.place(repo_id).ok()?;
        PathGuard::new(root).ok()?.entry(&path).ok()
    }

    fn token(&self, grant: ArtifactGrant) -> String {
        let mut grants = self.grants.lock();
        if let Some((token, _)) = grants.iter().find(|(_, held)| **held == grant) {
            return token.clone();
        }
        let token = Uuid::new_v4().simple().to_string();
        grants.insert(token.clone(), grant);
        token
    }

    fn url(token: &str, name: &str) -> String {
        format!(
            "{}/{token}/{}",
            ArtifactGuard::origin(),
            utf8_percent_encode(name, Self::PART)
        )
    }

    fn send(file: &Path, name: &str, policy: &str) -> Response<Vec<u8>> {
        let Some((kind, mime)) = ArtifactKind::of(name) else {
            return Self::refused(StatusCode::NOT_FOUND);
        };
        let Ok(opened) = fs::File::open(file) else {
            return Self::refused(StatusCode::NOT_FOUND);
        };
        match opened.metadata() {
            Ok(metadata) if !metadata.is_file() => return Self::refused(StatusCode::NOT_FOUND),
            Ok(metadata) if metadata.len() > Self::SIZE_LIMIT => {
                return Self::refused(StatusCode::PAYLOAD_TOO_LARGE);
            }
            Ok(_) => {}
            Err(_) => return Self::refused(StatusCode::NOT_FOUND),
        }
        let mut body = Vec::new();
        if opened
            .take(Self::SIZE_LIMIT)
            .read_to_end(&mut body)
            .is_err()
        {
            return Self::refused(StatusCode::NOT_FOUND);
        }
        Self::given(kind, mime, policy, body)
    }

    // The answer that holds a file.
    fn given(
        kind: ArtifactKind,
        mime: &'static str,
        policy: &str,
        body: Vec<u8>,
    ) -> Response<Vec<u8>> {
        let mut response = Self::response(StatusCode::OK, policy, body);
        let headers = response.headers_mut();
        headers.insert(header::CONTENT_TYPE, header::HeaderValue::from_static(mime));
        // A sandboxed page has no origin, so the webview asks for CORS on a module or a font.
        if matches!(kind, ArtifactKind::Script | ArtifactKind::Font) {
            headers.insert(
                header::ACCESS_CONTROL_ALLOW_ORIGIN,
                header::HeaderValue::from_static("*"),
            );
        }
        response
    }

    fn refused(status: StatusCode) -> Response<Vec<u8>> {
        Self::response(status, ArtifactGuard::REFUSED_POLICY, Vec::new())
    }

    fn response(status: StatusCode, policy: &str, body: Vec<u8>) -> Response<Vec<u8>> {
        let mut response = Response::new(body);
        *response.status_mut() = status;
        let headers = response.headers_mut();
        for (name, value) in [
            ("content-security-policy", policy),
            ("x-content-type-options", "nosniff"),
            ("referrer-policy", "no-referrer"),
            ("x-dns-prefetch-control", "off"),
            ("cache-control", "no-store"),
        ] {
            if let Ok(value) = header::HeaderValue::from_str(value) {
                headers.insert(name, value);
            }
        }
        response
    }
}
