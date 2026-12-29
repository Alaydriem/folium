use std::io;
use std::net::SocketAddr;
use std::time::Duration;

use axum::Router;
use axum::extract::{ConnectInfo, Request};
use common::curia;
use hyper::body::Incoming;
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper_util::rt::{TokioIo, TokioTimer};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinSet;
use tokio::time::{Instant, sleep};
use tower::ServiceExt;

use super::{Bounds, Connections, Link, Socket};
use crate::Caller;

// Takes connections and holds each one to the bounds.
pub struct HttpServer {
    router: Router,
    bounds: Bounds,
    connections: Connections,
}

impl HttpServer {
    // Enough for the head of any request that is let through.
    const BUFFER: usize = 16 * 1024;
    const ACCEPT_PAUSE: Duration = Duration::from_millis(200);
    const ACCEPT_LOG_GAP: Duration = Duration::from_secs(60);

    pub fn new(router: Router, bounds: Bounds, behind_proxy: bool) -> Self {
        Self {
            router,
            bounds,
            connections: Connections::new(bounds, behind_proxy),
        }
    }

    // Runs until it is dropped, and then ends every connection too.
    pub async fn run(self, listener: TcpListener) -> io::Result<()> {
        let mut open = JoinSet::new();
        let mut logged: Option<Instant> = None;
        loop {
            let accepted = listener.accept().await;
            while open.try_join_next().is_some() {}
            match accepted {
                Ok((stream, peer)) => {
                    // With no place left the stream is dropped, which closes it.
                    if let Some(link) = self.connections.admit(Caller::network(peer.ip())) {
                        open.spawn(self.connection(stream, peer, link));
                    }
                }
                // Most often no file is free. That passes when connections end.
                Err(error) => {
                    if logged.is_none_or(|at| at.elapsed() >= Self::ACCEPT_LOG_GAP) {
                        curia::warn!("cannot accept a connection", { error: error.to_string() });
                        logged = Some(Instant::now());
                    }
                    sleep(Self::ACCEPT_PAUSE).await;
                }
            }
        }
    }

    fn connection(
        &self,
        stream: TcpStream,
        peer: SocketAddr,
        link: Link,
    ) -> impl Future<Output = ()> + Send + 'static {
        let router = self.router.clone();
        let requests = link.clone();
        let service = service_fn(move |mut request: Request<Incoming>| {
            request.extensions_mut().insert(ConnectInfo(peer));
            request.extensions_mut().insert(requests.clone());
            router.clone().oneshot(request)
        });
        let serving = http1::Builder::new()
            .timer(TokioTimer::new())
            .header_read_timeout(self.bounds.head_wait)
            .max_buf_size(Self::BUFFER)
            .serve_connection(
                TokioIo::new(Socket::new(stream, self.bounds.write_wait)),
                service,
            );
        async move {
            tokio::select! {
                // A connection that fails is the matter of its caller alone.
                _ = serving => {}
                () = link.closed() => {}
            }
        }
    }
}
