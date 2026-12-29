use std::future::Future;
use std::sync::Arc;

use bytes::{Bytes, BytesMut};
use reqwest::{Body, Client, RequestBuilder, Response, Url, header, redirect};
use tokio::runtime::{Builder, Runtime};
use tokio::task::JoinHandle;

use super::failure::HttpFailure;
use super::offered_login::OfferedLogin;
use super::plain_http::PlainHttp;
use crate::services::WebTls;
use crate::services::sync::git::git_network::GitNetwork;

// One fetch or one push with one server. The calls of libgit2 block, so the web client runs on a
// runtime that turns only while one of them waits.
pub(crate) struct HttpSession {
    runtime: Runtime,
    client: Client,
    // The address of the repo after the redirects.
    base: Url,
    login: Option<(String, String)>,
}

impl HttpSession {
    pub const FETCH: &'static str = "git-upload-pack";
    pub const PUSH: &'static str = "git-receive-pack";
    const REDIRECTS: usize = 5;
    const REFS: &'static str = "/info/refs";

    // Asks for the refs. This is the one request that follows a redirect and that answers a
    // question for a login. The others then go to the address that was found.
    pub fn open(
        url: &str,
        service: &'static str,
        plain: PlainHttp,
    ) -> Result<(Arc<Self>, (Response, Bytes)), git2::Error> {
        let base =
            Url::parse(url).map_err(|_| HttpFailure::refused("that is not a web address"))?;
        let user = Some(base.username().to_string()).filter(|user| !user.is_empty());
        let mut session = Self {
            runtime: Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| HttpFailure::network(&e.to_string()))?,
            client: Self::client(plain)?,
            base: Self::bare(base),
            login: None,
        };
        let answer = session.find(service, plain, user.as_deref())?;
        let start = if service == Self::PUSH {
            session.push_refs(answer)?
        } else {
            (answer, Bytes::new())
        };
        Ok((Arc::new(session), start))
    }

    pub fn post(&self, service: &str, body: Body) -> RequestBuilder {
        let request = self
            .client
            .post(Self::under(&self.base, &format!("/{service}")))
            .header(
                header::CONTENT_TYPE,
                format!("application/x-{service}-request"),
            )
            .header(header::ACCEPT, format!("application/x-{service}-result"))
            .body(body);
        self.signed(request)
    }

    pub fn has_login(&self) -> bool {
        self.login.is_some()
    }

    pub fn checked(
        answer: Result<Response, reqwest::Error>,
        with_login: bool,
    ) -> Result<Response, git2::Error> {
        let answer = answer.map_err(HttpFailure::web)?;
        match answer.status().as_u16() {
            200 => Ok(answer),
            status => Err(HttpFailure::status(status, with_login)),
        }
    }

    pub fn spawn<T: Send + 'static>(
        &self,
        work: impl Future<Output = T> + Send + 'static,
    ) -> JoinHandle<T> {
        self.runtime.spawn(work)
    }

    // Waits for one step, for as long as a server may be silent.
    pub fn wait<T>(&self, step: impl Future<Output = T>) -> Result<T, git2::Error> {
        self.runtime
            .block_on(async { tokio::time::timeout(GitNetwork::limits().idle, step).await })
            .map_err(|_| HttpFailure::network("no answer in time"))
    }

    fn client(plain: PlainHttp) -> Result<Client, git2::Error> {
        let builder = Client::builder()
            // Some servers give a web page to a client that does not start like this.
            .user_agent("git/2.0 (Folium)")
            .https_only(plain == PlainHttp::Refused)
            .redirect(redirect::Policy::none())
            .referer(false)
            .connect_timeout(GitNetwork::limits().connect);
        WebTls::with_roots(builder)
            .build()
            .map_err(HttpFailure::web)
    }

    fn find(
        &mut self,
        service: &str,
        plain: PlainHttp,
        user: Option<&str>,
    ) -> Result<Response, git2::Error> {
        // The login belongs to this server and to no other.
        let home = self.base.origin();
        let mut target = Self::under(&self.base, Self::REFS);
        target.set_query(Some(&format!("service={service}")));
        let mut redirects = 0;
        loop {
            if !plain.allows(&target) {
                return Err(HttpFailure::refused("git needs an https address"));
            }
            let request = self.signed(self.client.get(target.clone()));
            let answer = self.wait(request.send())?.map_err(HttpFailure::web)?;
            match answer.status().as_u16() {
                401 if self.login.is_none() && target.origin() == home => {
                    let login = OfferedLogin::answer(target.as_str(), user);
                    self.login = Some(login.ok_or_else(HttpFailure::auth)?);
                }
                301 | 302 | 303 | 307 | 308 => {
                    redirects += 1;
                    if redirects > Self::REDIRECTS {
                        return Err(HttpFailure::refused("the server redirects too many times"));
                    }
                    target = Self::moved(&target, &answer)?;
                    if target.origin() != home {
                        self.login = None;
                    }
                }
                _ => {
                    let answer = Self::checked(Ok(answer), self.has_login())?;
                    self.base = Self::repo_of(&target, &answer, service)?;
                    return Ok(answer);
                }
            }
        }
    }

    fn moved(from: &Url, answer: &Response) -> Result<Url, git2::Error> {
        answer
            .headers()
            .get(header::LOCATION)
            .and_then(|place| place.to_str().ok())
            .and_then(|place| from.join(place).ok())
            .map(Self::bare)
            .ok_or_else(|| HttpFailure::refused("the server moved the repository to nowhere"))
    }

    fn repo_of(target: &Url, answer: &Response, service: &str) -> Result<Url, git2::Error> {
        let kind = answer
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|kind| kind.to_str().ok())
            .unwrap_or_default();
        let path = target.path().strip_suffix(Self::REFS);
        match path {
            Some(path) if kind.starts_with(&format!("application/x-{service}-advertisement")) => {
                let mut base = target.clone();
                base.set_path(path);
                base.set_query(None);
                Ok(base)
            }
            _ => Err(HttpFailure::no_repo()),
        }
    }

    // Without a report libgit2 does not read the answer to a push, and would call a push good
    // that never arrived.
    fn push_refs(&self, mut answer: Response) -> Result<(Response, Bytes), git2::Error> {
        let mut refs = BytesMut::new();
        while let Some(chunk) = self.wait(answer.chunk())?.map_err(HttpFailure::web)? {
            refs.extend_from_slice(&chunk);
        }
        let sign = b"report-status";
        if !refs.windows(sign.len()).any(|part| part == sign) {
            return Err(HttpFailure::refused(
                "the server does not report what it did with the sent versions",
            ));
        }
        Ok((answer, refs.freeze()))
    }

    fn signed(&self, request: RequestBuilder) -> RequestBuilder {
        match &self.login {
            Some((name, token)) => request.basic_auth(name, Some(token)),
            None => request,
        }
    }

    // An address without a login in it.
    fn bare(mut url: Url) -> Url {
        // These fail only for an address that has no server, which cannot hold a login.
        let _ = url.set_username("");
        let _ = url.set_password(None);
        url.set_fragment(None);
        url
    }

    fn under(base: &Url, path: &str) -> Url {
        let mut url = base.clone();
        url.set_path(&format!("{}{path}", base.path().trim_end_matches('/')));
        url
    }
}
