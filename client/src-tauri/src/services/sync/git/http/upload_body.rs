use std::io;
use std::pin::Pin;
use std::task::{Context, Poll};

use bytes::Bytes;
use http_body::{Body, Frame};
use tokio::sync::mpsc::Receiver;

// A request body that is sent while git still makes it. `None` is the end. A channel that closes
// without it means git gave up, and then the request must not look whole.
pub(crate) struct UploadBody {
    parts: Receiver<Option<Bytes>>,
}

impl UploadBody {
    pub fn new(parts: Receiver<Option<Bytes>>) -> Self {
        Self { parts }
    }
}

impl Body for UploadBody {
    type Data = Bytes;
    type Error = io::Error;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, io::Error>>> {
        self.parts.poll_recv(context).map(|part| match part {
            Some(Some(bytes)) => Some(Ok(Frame::data(bytes))),
            Some(None) => None,
            None => Some(Err(io::ErrorKind::BrokenPipe.into())),
        })
    }
}
