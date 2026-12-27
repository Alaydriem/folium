use bytes::Bytes;
use reqwest::Response;
use tokio::sync::mpsc::Sender;
use tokio::task::JoinHandle;

// How far one request is.
pub(crate) enum ExchangeState {
    // Small enough to send in one piece so far.
    Collecting(Vec<u8>),
    Uploading {
        parts: Sender<Option<Bytes>>,
        answer: JoinHandle<Result<Response, git2::Error>>,
    },
    // `ready` is the part of the answer that is here and not read yet.
    Reading {
        answer: Response,
        ready: Bytes,
    },
    Failed,
}
