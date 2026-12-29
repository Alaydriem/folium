use std::sync::Arc;

// 48 hex digits, in lower case only. One name has one form, so the way a sender writes
// it cannot say anything.
#[derive(Clone, PartialEq, Eq, Hash)]
pub struct ChannelName(Arc<str>);

impl ChannelName {
    const LENGTH: usize = 48;

    pub fn parse(name: &str) -> Option<Self> {
        let digits = name
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
        (name.len() == Self::LENGTH && digits).then(|| Self(name.into()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}
