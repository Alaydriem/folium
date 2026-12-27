// The limits for a sync that would delete files without a question.
pub struct Safety;

impl Safety {
    // From this many files on, a part of the repo counts too.
    const SHARE_FROM: usize = 5;
    // One part in this many: 25 percent.
    const SHARE: usize = 4;

    // Whether `deleted` of `tracked` files need an answer. `limit` is the repo setting.
    pub fn stops(deleted: usize, tracked: usize, limit: u32) -> bool {
        deleted > 0
            && (deleted >= limit as usize
                || (deleted >= Self::SHARE_FROM && deleted.saturating_mul(Self::SHARE) >= tracked))
    }
}
