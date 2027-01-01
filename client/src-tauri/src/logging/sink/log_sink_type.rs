use tauri_plugin_curia::curia::{Level, LogEvent, Sink};
use tauri_plugin_curia::{ConsoleSink, FileSink};

use crate::services::reports::ErrorSink;

pub enum LogSinkType {
    Console(ConsoleSink),
    File(FileSink),
    Errors(ErrorSink),
}

impl Sink for LogSinkType {
    fn level(&self) -> Level {
        match self {
            Self::Console(sink) => sink.level(),
            Self::File(sink) => sink.level(),
            Self::Errors(sink) => sink.level(),
        }
    }

    fn emit(&self, event: &LogEvent) {
        match self {
            Self::Console(sink) => sink.emit(event),
            Self::File(sink) => sink.emit(event),
            Self::Errors(sink) => sink.emit(event),
        }
    }
}
