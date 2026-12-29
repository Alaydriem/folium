use super::CloneLogin;
use common::errors::SyncError;
use common::structs::sync::backend::BusyState;

use super::git::Redactor;
use super::retry_rule::RetryRule;
use super::run_outcome::RunOutcome;

// The sentence of each state. Each one says what the person can do.
pub(crate) struct StateText;

impl StateText {
    pub const MISSING: &'static str =
        "The notebook folder is not there. Connect its drive or put the folder back.";
    pub const EMPTY: &'static str = "The notebook folder holds no files, so Folium changed nothing. \
         Put the files back, or add a note.";
    pub const NOT_A_REPO: &'static str = "This folder has no git data. Put the notebook back, or \
         remove it from Folium and add it again.";
    pub const NO_BRANCH_KNOWN: &'static str =
        "Folium does not know which branch to sync. Turn sync off and on again.";
    pub const REFUSED: &'static str = "The server kept refusing the changes because another \
         device sent at the same time. Press Sync now to try again.";
    pub const TOKEN_UNREAD: &'static str = "Folium could not read the token of this notebook. Unlock \
         the device, then press Sync now.";
    pub const CHANGING: &'static str = "Files kept changing while Folium synced. Press Sync now \
         when the other program is done.";

    pub const NOT_REPAIRED: &'static str = "A file of this notebook has a temporary name, and \
         Folium could not rename it back. Close other programs that use it, then press Sync now.";

    pub const LOCK_STAYS: &'static str = "An earlier stop left a lock file in this notebook, and \
         Folium could not remove it. It tries again with the next sync.";

    // Starts the fault of a push that the server refused, which is told in words of its own.
    pub const NOT_SENT: &'static str = "the server did not take what was sent";

    pub const OTHER_NOTES: &'static str = "This address already holds other notes. Folium did \
         not change anything. Use an empty repository, or clone this one instead.";

    pub fn detached(branch: &str) -> String {
        format!("No branch is checked out. Check out {branch} in your git program to sync again.")
    }

    pub fn other_branch(current: &str, wanted: &str) -> String {
        format!(
            "This notebook is on the branch {current}. Sync was turned on for {wanted}. Switch back \
             to {wanted}, or turn sync off and on again."
        )
    }

    pub fn busy(busy: BusyState) -> String {
        let what = match busy {
            BusyState::IndexLocked | BusyState::Other => {
                return "Another program is using this notebook. Folium waits and tries again. If no \
                        program runs, remove the file .git/index.lock."
                    .to_string();
            }
            BusyState::Merge => "A merge",
            BusyState::Rebase => "A rebase",
            BusyState::CherryPick => "A cherry-pick",
            BusyState::Revert => "A revert",
            BusyState::Bisect => "A bisect",
            BusyState::UnmergedFiles => "A merge with unsolved files",
        };
        format!(
            "{what} from another program is open in this notebook. Finish or cancel it there. Folium \
             waits."
        )
    }

    // What the person reads when a clone did not work.
    pub fn clone_failure(error: &anyhow::Error, login: &CloneLogin) -> String {
        let text = match error.downcast_ref::<SyncError>() {
            Some(SyncError::Auth) => login.refusal(),
            Some(SyncError::Network(_)) => {
                "The server did not answer. Check the address and your connection."
            }
            Some(SyncError::NoRepoThere) => {
                "There is no repository at this address, or the token cannot see it."
            }
            Some(SyncError::Stopped) => "The clone was stopped.",
            // The kind of the error says nothing to a person.
            Some(SyncError::Git(text) | SyncError::Io(text)) => return Self::sentence(text),
            _ => return Self::sentence(&error.to_string()),
        };
        text.to_string()
    }

    // A capital first letter, a full stop, and no login of an address.
    fn sentence(text: &str) -> String {
        let text = Redactor::clean(text.trim());
        let mut letters = text.chars();
        let Some(first) = letters.next() else {
            return "The clone did not work.".to_string();
        };
        let mut out: String = first.to_uppercase().chain(letters).collect();
        if !out.ends_with(['.', '!', '?']) {
            out.push('.');
        }
        out
    }

    pub fn outcome(error: &SyncError) -> RunOutcome {
        let failed = |message: &str, needs_token, retry| RunOutcome::Failed {
            message: message.to_string(),
            needs_token,
            retry,
        };
        match error {
            // Only a look gives the last two, and a look shows nothing.
            SyncError::Network(_) | SyncError::HeldBack | SyncError::NoQuietLogin => {
                RunOutcome::Offline
            }
            SyncError::Stopped => RunOutcome::Stopped,
            SyncError::Busy(busy) => RunOutcome::Busy(Self::busy(*busy)),
            SyncError::RepoMoved => RunOutcome::Busy(Self::busy(BusyState::Other)),
            SyncError::Auth | SyncError::Forbidden => failed(
                "The server refused the token. Set a new token for this notebook.",
                true,
                RetryRule::Person,
            ),
            SyncError::NotARepo => RunOutcome::Paused(Self::NOT_A_REPO.to_string()),
            SyncError::Detached => RunOutcome::Paused(
                "No branch is checked out. Check one out in your git program.".to_string(),
            ),
            SyncError::FilteredFiles { paths } => RunOutcome::Paused(format!(
                "Changes from another device touch {} files that a git filter handles, such as \
                 Git LFS. Folium cannot write them. Merge them with your git program.",
                paths.len()
            )),
            SyncError::SparseCheckout => RunOutcome::Paused(
                "This notebook uses a sparse checkout, which Folium does not support. Turn the \
                 sparse checkout off in your git program."
                    .to_string(),
            ),
            SyncError::Certificate(_) => failed(
                "The server's certificate is not trusted. Check the remote address, or the \
                 certificate of the server.",
                false,
                RetryRule::Person,
            ),
            SyncError::UnrelatedHistories => failed(Self::OTHER_NOTES, false, RetryRule::Person),
            SyncError::NoRepoThere => failed(
                "The server has no repository at this address, or the token does not open it. Check \
                 the remote address and the token.",
                false,
                RetryRule::Person,
            ),
            SyncError::Git(text) if text.starts_with(Self::NOT_SENT) => failed(
                "The server refused to take the changes. It can have a limit on how much it takes \
                 at once. Your notes stay on this device.",
                false,
                RetryRule::Person,
            ),
            _ => failed(
                "Sync did not work. Press Sync now to try again. The log holds the details.",
                false,
                RetryRule::Counted,
            ),
        }
    }
}
