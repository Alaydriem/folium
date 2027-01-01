use std::sync::Arc;

use common::structs::AppEvent;
use tokio::sync::broadcast::{Receiver, error::RecvError};
use tokio_util::sync::CancellationToken;

use super::ReportService;

// Writes the usage events that the services tell on the bus.
pub struct UsageListener {
    reports: Arc<ReportService>,
    events: Receiver<AppEvent>,
}

impl UsageListener {
    pub fn new(reports: Arc<ReportService>, events: Receiver<AppEvent>) -> Self {
        Self { reports, events }
    }

    pub async fn run(mut self, shutdown: CancellationToken) {
        let heard = async {
            loop {
                match self.events.recv().await {
                    Ok(AppEvent::Usage(event)) => {
                        self.reports.usage(event);
                    }
                    Ok(_) | Err(RecvError::Lagged(_)) => {}
                    Err(RecvError::Closed) => break,
                }
            }
        };
        tokio::select! {
            _ = shutdown.cancelled() => {}
            _ = heard => {}
        }
    }
}
