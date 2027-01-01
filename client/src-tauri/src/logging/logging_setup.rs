use std::path::PathBuf;

use parking_lot::Mutex;
use tauri_plugin_curia::curia;

use super::{HumanFormatter, JsonFormatter, LogSinkType};
use crate::services::reports::ErrorSink;

// A process has one logger, and a second one cannot take its place.
static INSTALLED: Mutex<bool> = Mutex::new(false);

pub(crate) struct LoggingSetup {
    log_dir: PathBuf,
}

impl LoggingSetup {
    const MAX_FILE_SIZE: u64 = 25 * 1024 * 1024;
    const ARCHIVES_KEPT: usize = 3;
    // At debug these write request addresses, and a remote address can hold a token.
    const QUIET_TARGETS: [&str; 4] = ["hyper", "h2", "rustls", "reqwest"];

    pub(crate) fn new(log_dir: PathBuf) -> Self {
        Self { log_dir }
    }

    // Does nothing after the first time.
    pub(crate) fn install(&self) -> Result<(), anyhow::Error> {
        let mut installed = INSTALLED.lock();
        if *installed {
            return Ok(());
        }

        let mut sinks = vec![
            LogSinkType::Console(tauri_plugin_curia::ConsoleSink::new(
                Self::level(),
                HumanFormatter::new().formatter(),
            )),
            LogSinkType::Errors(ErrorSink::new()),
        ];

        // An unwritable log directory degrades to the console only.
        let file_error = match self.file_sink() {
            Ok(file) => {
                sinks.push(file);
                None
            }
            Err(e) => Some(e),
        };

        let mut filter = curia::Filter::new(curia::Threshold::At(Self::level()));
        for target in Self::QUIET_TARGETS {
            filter.add_target(target, curia::Threshold::At(curia::Level::Warn));
        }
        curia::Logger::install(Box::new(
            curia::Dispatcher::new(sinks).with_filter(filter.clone()),
        ))
        .map_err(|e| anyhow::anyhow!(e.to_string()))?;
        *installed = true;

        use tracing_subscriber::prelude::*;
        tracing_subscriber::registry()
            .with(curia::TracingBridge::to_global().with_filter(filter))
            .init();

        if curia::TracingBridge::install_log_capture().is_err() {
            curia::warn!("log capture is not available");
        }

        if let Some(error) = file_error {
            curia::warn!("the log file is not available", { "error": error.to_string() });
        }

        Ok(())
    }

    fn file_sink(&self) -> Result<LogSinkType, anyhow::Error> {
        tauri_plugin_curia::FileSink::with_rotation(
            self.log_dir.clone(),
            "folium".to_string(),
            Self::level(),
            JsonFormatter::new().formatter(),
            Self::MAX_FILE_SIZE,
            tauri_plugin_curia::RotationStrategy::KeepSome(Self::ARCHIVES_KEPT),
            tauri_plugin_curia::TimezoneStrategy::UseUtc,
            tauri_plugin_curia::FileOpenStrategy::Append,
        )
        .map(LogSinkType::File)
        .map_err(|e| anyhow::anyhow!(e.to_string()))
    }

    fn level() -> curia::Level {
        match std::env::var("LOG_LEVEL")
            .unwrap_or_default()
            .to_lowercase()
            .as_str()
        {
            "error" => curia::Level::Error,
            "warn" => curia::Level::Warn,
            "debug" => curia::Level::Debug,
            "trace" => curia::Level::Trace,
            _ => curia::Level::Info,
        }
    }
}
