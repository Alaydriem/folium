use tauri_plugin_curia::curia::{Level, LogEvent, Sink};
use tauri_plugin_curia::{ConsoleSink, FileSink};

pub enum LogSinkType {
    Console(ConsoleSink),
    File(FileSink),
}

impl Sink for LogSinkType {
    fn level(&self) -> Level {
        match self {
            Self::Console(sink) => sink.level(),
            Self::File(sink) => sink.level(),
        }
    }

    fn emit(&self, event: &LogEvent) {
        match self {
            Self::Console(sink) => sink.emit(event),
            Self::File(sink) => sink.emit(event),
        }
    }
}
