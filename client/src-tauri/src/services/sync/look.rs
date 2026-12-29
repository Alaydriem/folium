use std::path::PathBuf;
use std::time::Duration;

use common::errors::SyncError;
use common::structs::sync::backend::{Credentials, HelperLogin};
use common::traits::SyncBackend;
use parking_lot::Mutex;
use tauri_plugin_curia::curia;

use super::backend_slot::BackendSlot;
use super::sync_context::SyncContext;
use super::{Looked, Surface};

// Asks the server of one repo only for the ids of its branches. It writes nothing to the repo, and
// takes no lock that a person waits for.
#[derive(Default)]
pub struct Look {
    // The last new id of the server, so that one id starts one sync.
    seen: Mutex<Option<String>>,
}

impl Look {
    pub(crate) const LONGEST: Duration = Duration::from_secs(10 * 60);

    pub fn new() -> Self {
        Self::default()
    }

    // While the sync server tells of new things, a look is only for what it does not know.
    const SLOW: Duration = Duration::from_secs(2 * 60);

    // The wait doubles with each failure.
    pub fn period(surface: Surface, failures: u32) -> Duration {
        Self::period_at(surface, false, failures)
    }

    pub(crate) fn period_at(surface: Surface, slow: bool, failures: u32) -> Duration {
        let usual = match surface {
            _ if slow => Self::SLOW,
            Surface::Open => Duration::from_secs(30),
            Surface::Hidden => Duration::from_secs(120),
            Surface::Phone => Duration::from_secs(60),
        };
        // A higher power is far over the longest wait already.
        usual
            .saturating_mul(1 << failures.min(10))
            .min(Self::LONGEST)
    }

    // `tracked` is where the last fetch or push of this device left the branch.
    pub fn judge(&self, remote: Option<&str>, tracked: Option<&str>) -> Looked {
        let Some(remote) = remote.filter(|remote| Some(*remote) != tracked) else {
            return Looked::Same;
        };
        let mut seen = self.seen.lock();
        if seen.as_deref() == Some(remote) {
            return Looked::Same;
        }
        *seen = Some(remote.to_string());
        Looked::New
    }

    // An error stays here: the next full sync tells the person.
    pub(crate) async fn run(&self, context: &SyncContext, repo_id: &str) -> Looked {
        let Ok(repo) = context.repos.get(repo_id).await else {
            return Looked::Skipped;
        };
        let slot = context.slot(repo_id);
        // A sync that runs, or an answer, reads the server itself.
        let busy = slot.gate.try_lock().is_err() || slot.status.lock().running;
        let root = PathBuf::from(repo.root);
        let off = !repo.settings.sync_on || context.paused();
        if off || context.stopping() || busy || !root.is_dir() {
            return Looked::Skipped;
        }
        let token = context.tokens.get(repo_id).ok().flatten();
        let (kept, wanted) = {
            let login = slot.login.lock();
            (login.kept.clone(), login.wanted)
        };
        let has_login = token.is_some() || kept.is_some();
        if wanted && !has_login {
            return Looked::Skipped;
        }
        match Self::ids(root, token, kept).await {
            Ok((remote, tracked)) => self.judge(remote.as_deref(), tracked.as_deref()),
            Err(SyncError::NoQuietLogin) => Looked::Skipped,
            Err(SyncError::HeldBack) => {
                curia::info!("the server asks to wait", { "repo_id": repo_id.to_string() });
                Looked::HeldBack
            }
            Err(SyncError::Auth) => {
                let mut login = slot.login.lock();
                login.kept = None;
                login.wanted = !has_login;
                match has_login {
                    true => Looked::Failed,
                    false => Looked::Skipped,
                }
            }
            Err(e) => {
                // The words of an error can hold a path, so only its kind is logged.
                curia::info!("a look did not reach the server", {
                    "repo_id": repo_id.to_string(),
                    "kind": Self::kind(&e),
                });
                Looked::Failed
            }
        }
    }

    fn kind(error: &SyncError) -> &'static str {
        match error {
            SyncError::Network(_) => "network",
            SyncError::Certificate(_) => "certificate",
            SyncError::NoRepoThere => "no_repo_there",
            SyncError::NotARepo => "not_a_repo",
            SyncError::Detached => "detached",
            SyncError::Stopped => "stopped",
            _ => "other",
        }
    }

    // The id on the server, and the one that this device knows.
    async fn ids(
        root: PathBuf,
        token: Option<String>,
        kept: Option<HelperLogin>,
    ) -> Result<(Option<String>, Option<String>), SyncError> {
        let mut backend = BackendSlot::open(root).await?;
        backend
            .call(move |b| {
                b.set_credentials(Credentials {
                    username: None,
                    token,
                });
                let remote = b.remote_tip(kept.as_ref())?;
                Ok((remote, b.tracked_tip()?))
            })
            .await
    }
}
