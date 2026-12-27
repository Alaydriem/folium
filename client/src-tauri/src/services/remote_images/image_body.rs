use std::future::Future;

// The bytes of an answer, part by part.
pub trait ImageBody: Send {
    // None at the end.
    fn chunk(&mut self) -> impl Future<Output = Result<Option<Vec<u8>>, anyhow::Error>> + Send;
}
