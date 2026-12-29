use super::ChannelName;

// A channel rang. The one device that rang it does not hear it.
#[derive(Clone)]
pub struct Ring {
    pub channel: ChannelName,
    pub except: Option<i64>,
}
