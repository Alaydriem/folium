use std::cmp::{Ordering, Reverse};

use common::structs::{SearchGroup, SearchHit};

use super::{SearchRank, TextSource};
use crate::services::links::FileSet;

// A hit with what its place in the answer depends on.
pub struct RankedHit {
    pub rank: SearchRank,
    pub hit: SearchHit,
    // None for a file whose text no word needs.
    pub source: Option<TextSource>,
}

impl RankedHit {
    // The order of the answer. `from` is the folder of the note that asks.
    pub fn order(&self, other: &Self, from: Option<&str>) -> Ordering {
        self.rank
            .cmp(&other.rank)
            .then_with(|| self.more_matches(other))
            .then_with(|| self.is_elsewhere(from).cmp(&other.is_elsewhere(from)))
            .then_with(|| self.order_by_time(other))
    }

    // The order of the list of the newest files, where no word was asked for.
    pub fn order_by_time(&self, other: &Self) -> Ordering {
        let key = |ranked: &Self| Reverse(ranked.hit.modified_ms);
        key(self)
            .cmp(&key(other))
            .then_with(|| self.hit.title.cmp(&other.hit.title))
            .then_with(|| self.hit.path.cmp(&other.hit.path))
            .then_with(|| self.hit.repo_id.cmp(&other.hit.repo_id))
    }

    // Matches count only among the hits that need their text.
    fn more_matches(&self, other: &Self) -> Ordering {
        if self.hit.group == SearchGroup::Text {
            other.hit.matches.cmp(&self.hit.matches)
        } else {
            Ordering::Equal
        }
    }

    fn is_elsewhere(&self, from: Option<&str>) -> bool {
        from.is_some_and(|folder| FileSet::folder_of(&self.hit.path) != folder)
    }
}
