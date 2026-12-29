// Waits until the host stops the server.
pub struct Shutdown;

impl Shutdown {
    #[cfg(unix)]
    pub async fn asked() -> std::io::Result<()> {
        use tokio::signal::unix::{SignalKind, signal};
        // Docker stops a container with this one.
        let mut stop = signal(SignalKind::terminate())?;
        tokio::select! {
            _ = stop.recv() => Ok(()),
            result = tokio::signal::ctrl_c() => result,
        }
    }

    #[cfg(not(unix))]
    pub async fn asked() -> std::io::Result<()> {
        tokio::signal::ctrl_c().await
    }
}
