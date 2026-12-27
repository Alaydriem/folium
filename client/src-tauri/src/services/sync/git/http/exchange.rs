use std::io::{self, Read, Write};
use std::mem;
use std::sync::Arc;

use bytes::{Buf, Bytes};
use reqwest::{Body, Response};
use tokio::sync::mpsc;

use super::exchange_state::ExchangeState;
use super::failure::HttpFailure;
use super::session::HttpSession;
use super::upload_body::UploadBody;

// One request and its answer, as the stream that libgit2 writes to and then reads from.
pub(crate) struct HttpExchange {
    session: Arc<HttpSession>,
    service: &'static str,
    state: ExchangeState,
}

impl HttpExchange {
    // A longer request is sent in parts, so it does not have to fit in memory. The git program
    // changes at the same size.
    const ONE_PIECE: usize = 1024 * 1024;
    const PARTS_WAITING: usize = 4;

    pub fn sending(session: Arc<HttpSession>, service: &'static str) -> Self {
        Self {
            session,
            service,
            state: ExchangeState::Collecting(Vec::new()),
        }
    }

    pub fn reading(
        session: Arc<HttpSession>,
        service: &'static str,
        (answer, ready): (Response, Bytes),
    ) -> Self {
        Self {
            session,
            service,
            state: ExchangeState::Reading { answer, ready },
        }
    }

    fn upload(&self, first: Vec<u8>) -> Result<ExchangeState, git2::Error> {
        let (parts, waiting) = mpsc::channel(Self::PARTS_WAITING);
        let request = self
            .session
            .post(self.service, Body::wrap(UploadBody::new(waiting)));
        let with_login = self.session.has_login();
        let answer = self
            .session
            .spawn(async move { HttpSession::checked(request.send().await, with_login) });
        let state = ExchangeState::Uploading { parts, answer };
        self.pass_on(state, Some(first.into()))
    }

    // Gives one part to the upload that runs.
    fn pass_on(
        &self,
        state: ExchangeState,
        part: Option<Bytes>,
    ) -> Result<ExchangeState, git2::Error> {
        let ExchangeState::Uploading { parts, answer } = state else {
            return Err(HttpFailure::network("the request is over"));
        };
        if self.session.wait(parts.send(part))?.is_ok() {
            return Ok(ExchangeState::Uploading { parts, answer });
        }
        // The server answered before it had everything. That answer says why.
        self.session
            .wait(answer)?
            .map_err(|_| HttpFailure::network("the request failed"))??;
        Err(HttpFailure::network("the server stopped listening"))
    }

    fn finish(&self, state: ExchangeState) -> Result<ExchangeState, git2::Error> {
        let answer = match state {
            ExchangeState::Collecting(bytes) => {
                let request = self.session.post(self.service, bytes.into());
                let sent = self.session.wait(request.send())?;
                HttpSession::checked(sent, self.session.has_login())?
            }
            ExchangeState::Uploading { .. } => {
                let ExchangeState::Uploading { answer, .. } = self.pass_on(state, None)? else {
                    return Err(HttpFailure::network("the request is over"));
                };
                self.session
                    .wait(answer)?
                    .map_err(|_| HttpFailure::network("the request failed"))??
            }
            reading => return Ok(reading),
        };
        Ok(ExchangeState::Reading {
            answer,
            ready: Bytes::new(),
        })
    }
}

impl Write for HttpExchange {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        let next = match mem::replace(&mut self.state, ExchangeState::Failed) {
            ExchangeState::Collecting(mut bytes) => {
                bytes.extend_from_slice(data);
                if bytes.len() > Self::ONE_PIECE {
                    self.upload(bytes)
                } else {
                    Ok(ExchangeState::Collecting(bytes))
                }
            }
            state => self.pass_on(state, Some(Bytes::copy_from_slice(data))),
        };
        self.state = next.map_err(HttpFailure::io)?;
        Ok(data.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Read for HttpExchange {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        let state = mem::replace(&mut self.state, ExchangeState::Failed);
        self.state = self.finish(state).map_err(HttpFailure::io)?;
        let ExchangeState::Reading { answer, ready } = &mut self.state else {
            return Err(io::ErrorKind::BrokenPipe.into());
        };
        while ready.is_empty() {
            let chunk = self
                .session
                .wait(answer.chunk())
                .and_then(|chunk| chunk.map_err(HttpFailure::web))
                .map_err(HttpFailure::io)?;
            match chunk {
                Some(chunk) => *ready = chunk,
                None => return Ok(0),
            }
        }
        let size = ready.len().min(into.len());
        ready.copy_to_slice(&mut into[..size]);
        Ok(size)
    }
}
