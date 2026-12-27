use common::structs::{SyncTrouble, TroubleKind};

use super::retry_rule::RetryRule;
use super::run_outcome::RunOutcome;
use super::sync_record::SyncRecord;
use super::unsent::Unsent;
use super::unsent_store::UnsentStore;

// Decides when the person must hear that a repo does not sync. What a later sync can still solve
// is no trouble.
pub(crate) struct TroubleFinder;

impl TroubleFinder {
    pub const OLD_MS: u64 = 24 * 60 * 60 * 1000;

    pub fn find(
        outcome: Option<&RunOutcome>,
        record: &SyncRecord,
        unsent: Option<&Unsent>,
        now_ms: u64,
    ) -> Option<SyncTrouble> {
        let (kind, reason) = Self::reason(outcome, record, unsent, now_ms)?;
        Some(SyncTrouble {
            kind,
            unsent: unsent.map_or(0, |mark| mark.files),
            reason,
        })
    }

    fn reason(
        outcome: Option<&RunOutcome>,
        record: &SyncRecord,
        unsent: Option<&Unsent>,
        now_ms: u64,
    ) -> Option<(TroubleKind, String)> {
        match outcome {
            Some(RunOutcome::Failed {
                needs_token: true, ..
            }) => {
                let reason = "The server refused the token.".to_string();
                return Some((TroubleKind::Token, reason));
            }
            Some(RunOutcome::Paused(reason)) => {
                return Some((TroubleKind::Paused, reason.clone()));
            }
            Some(RunOutcome::Failed {
                message,
                retry: RetryRule::Person,
                ..
            }) => return Some((TroubleKind::Failed, message.clone())),
            _ => {}
        }
        if record.author_missing {
            let reason = "Git needs a name for your changes.".to_string();
            return Some((TroubleKind::Author, reason));
        }
        if record.question.is_some() {
            let reason = "Many files were deleted. Sync waits for your answer.".to_string();
            return Some((TroubleKind::Deletions, reason));
        }
        let mark = unsent?;
        if mark.tries >= UnsentStore::MAX_TRIES {
            let reason = format!("Sync failed {} times.", mark.tries);
            return Some((TroubleKind::Tries, reason));
        }
        let reason = "The oldest change waits for more than 24 hours.".to_string();
        (now_ms.saturating_sub(mark.since_ms) > Self::OLD_MS).then_some((TroubleKind::Old, reason))
    }
}
