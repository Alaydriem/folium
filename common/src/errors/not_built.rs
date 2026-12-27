#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("not built yet")]
pub struct NotBuiltError;
