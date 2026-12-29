use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

// The task of the connection, and the two ways to end it.
pub(crate) struct RelayLink {
    // At once.
    pub cancel: CancellationToken,
    // After the rings that wait.
    pub closing: CancellationToken,
    pub task: JoinHandle<()>,
}
