use std::sync::Arc;

use common::structs::Repo;
use common::structs::sync::backend::StopFlag;
use tauri_plugin_curia::curia;
use tokio::task::JoinSet;

use super::RunAnswer;
use super::sync_context::SyncContext;

// One sync of each repo that has work to send.
pub(crate) struct WaitingRun {
    context: Arc<SyncContext>,
    stop: StopFlag,
}

impl WaitingRun {
    pub fn new(context: Arc<SyncContext>, stop: StopFlag) -> Self {
        Self { context, stop }
    }

    // All at once, so a server that does not answer cannot use up the time of the other repos.
    pub async fn run(&self) -> RunAnswer {
        let mut syncs = JoinSet::new();
        for repo in self.waiting().await.unwrap_or_default() {
            syncs.spawn(Self::sync(self.context.clone(), repo.id, self.stop.clone()));
        }
        while let Some(ended) = syncs.join_next().await {
            if let Err(e) = ended {
                curia::error!("a sync broke off", { "error": e.to_string() });
            }
        }
        match self.waiting().await {
            Some(repos) if repos.is_empty() => RunAnswer::Done,
            _ => RunAnswer::Again,
        }
    }

    async fn sync(context: Arc<SyncContext>, repo_id: String, stop: StopFlag) {
        let synced = context
            .sync_when(&repo_id, &stop, |now| Self::waits(&context, now))
            .await;
        if let Err(e) = synced {
            curia::warn!("a waiting repo could not sync", {
                "repo_id": repo_id,
                "error": e.to_string(),
            });
        }
    }

    // None when the list of repos cannot be read.
    async fn waiting(&self) -> Option<Vec<Repo>> {
        match self.context.repos.list().await {
            Ok(mut repos) => {
                repos.retain(|repo| Self::waits(&self.context, repo));
                Some(repos)
            }
            Err(e) => {
                curia::warn!("could not read the repos", { "error": e.to_string() });
                None
            }
        }
    }

    // A rename that was cut off needs the index, which only the window has. Until then its links
    // are half changed, so nothing of that repo is sent.
    fn waits(context: &SyncContext, repo: &Repo) -> bool {
        repo.settings.sync_on
            && !context.paused()
            && context.unsent.load(&repo.id).is_some_and(|mark| !mark.hold)
            && !context.journal.is_open(&repo.id)
    }
}
