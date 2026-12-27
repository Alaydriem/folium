use tokio::sync::mpsc::Sender;
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

use super::Trigger;

// The task that runs the schedule of one repo.
pub(crate) struct RepoWorker {
    pub triggers: Sender<Trigger>,
    pub cancel: CancellationToken,
    pub task: JoinHandle<()>,
}
