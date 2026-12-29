use std::sync::Arc;

use common::curia::{ConsoleSink, Dispatcher, InstallError, Level, LogEvent, Logger};

// One line for each event on the error stream, where Docker collects it.
pub struct ConsoleLog;

impl ConsoleLog {
    pub fn install() -> Result<(), InstallError> {
        let format = Arc::new(|event: &LogEvent| {
            format!(
                "{} {} {} {}",
                event.timestamp.to_rfc3339(),
                event.level.as_str(),
                event.message,
                serde_json::to_string(&event.fields).unwrap_or_default()
            )
        });
        Logger::install(Box::new(Dispatcher::new(vec![ConsoleSink::new(
            Level::Info,
            format,
        )])))
    }
}
