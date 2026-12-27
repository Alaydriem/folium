use std::sync::Arc;

use git2::transport::{Service, SmartSubtransport, SmartSubtransportStream};
use parking_lot::Mutex;

use super::exchange::HttpExchange;
use super::failure::HttpFailure;
use super::plain_http::PlainHttp;
use super::session::HttpSession;

// What libgit2 asks for each step of a fetch or a push.
pub(crate) struct HttpConnection {
    plain: PlainHttp,
    // Set by the first request, which finds the final address and the login.
    session: Mutex<Option<Arc<HttpSession>>>,
}

impl HttpConnection {
    pub fn new(plain: PlainHttp) -> Self {
        Self {
            plain,
            session: Mutex::new(None),
        }
    }

    fn start(&self, url: &str, service: &'static str) -> Result<HttpExchange, git2::Error> {
        let (session, answer) = HttpSession::open(url, service, self.plain)?;
        *self.session.lock() = Some(session.clone());
        Ok(HttpExchange::reading(session, service, answer))
    }

    fn go_on(&self, service: &'static str) -> Result<HttpExchange, git2::Error> {
        let session = self.session.lock().clone();
        session
            .map(|session| HttpExchange::sending(session, service))
            .ok_or_else(|| HttpFailure::network("the connection is closed"))
    }
}

impl SmartSubtransport for HttpConnection {
    fn action(
        &self,
        url: &str,
        action: Service,
    ) -> Result<Box<dyn SmartSubtransportStream>, git2::Error> {
        let exchange = match action {
            Service::UploadPackLs => self.start(url, HttpSession::FETCH)?,
            Service::ReceivePackLs => self.start(url, HttpSession::PUSH)?,
            Service::UploadPack => self.go_on(HttpSession::FETCH)?,
            Service::ReceivePack => self.go_on(HttpSession::PUSH)?,
        };
        Ok(Box::new(exchange))
    }

    fn close(&self) -> Result<(), git2::Error> {
        *self.session.lock() = None;
        Ok(())
    }
}
