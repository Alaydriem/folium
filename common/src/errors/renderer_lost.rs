use thiserror::Error;

// The process that draws a picture ended. The page is not at fault, so it is tried again.
#[derive(Debug, Error)]
#[error("the renderer ended before the picture was made")]
pub struct RendererLost;
