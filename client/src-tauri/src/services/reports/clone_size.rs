// The size of the git data of a clone, as one of three groups. 1 MB is 1,000,000 bytes.
pub struct CloneSize;

impl CloneSize {
    const SMALL: u64 = 10_000_000;
    const LARGE: u64 = 100_000_000;

    pub fn group(bytes: u64) -> &'static str {
        if bytes < Self::SMALL {
            "under 10 MB"
        } else if bytes <= Self::LARGE {
            "10 to 100 MB"
        } else {
            "over 100 MB"
        }
    }
}
