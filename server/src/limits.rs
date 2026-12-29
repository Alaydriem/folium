use std::time::Duration;

// What one person and one request may use.
pub struct Limits;

impl Limits {
    pub const CHANNELS: usize = 100;
    pub const DEVICES: i64 = 10;
    pub const REQUEST_BYTES: usize = 8 * 1024;
    // Lines a reader may be behind. More than one ring for each channel of a person.
    pub const QUEUE: usize = 128;
    // What one person may ring in this time, over all channels and devices.
    pub const RINGS: usize = 10;
    pub const RING_TIME: Duration = Duration::from_secs(60);
    pub const RING_GAP: Duration = Duration::from_secs(60);
    // How long a channel still counts for a person after the stream let go of it.
    pub const CHANNEL_HOLD: Duration = Duration::from_secs(60);
    pub const SIGN_OF_LIFE: Duration = Duration::from_secs(30);
    pub const ACCOUNT_CHECK: Duration = Duration::from_secs(2);
    pub const WRONG_CODES: usize = 10;
    pub const WRONG_CODE_TIME: Duration = Duration::from_secs(60);
    pub const DOOR_CLOSED: Duration = Duration::from_secs(15 * 60);
    pub const INVITE_LIFE: Duration = Duration::from_secs(24 * 60 * 60);
    pub const DEVICE_CODE_LIFE: Duration = Duration::from_secs(10 * 60);
}
