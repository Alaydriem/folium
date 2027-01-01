use std::borrow::Cow;

use sentry::protocol::{
    Addr, Context, DebugImage, DebugMeta, DeviceContext, Event, Exception, Frame, Level, Map,
    OsContext, Stacktrace, SymbolicDebugImage, User,
};

use super::{DeviceFacts, FramePath};

// The report that leaves the device. It is made new from the fields that are allowed, so a field
// that is not named here cannot be in it.
pub struct CleanEvent;

impl CleanEvent {
    const LONGEST_NAME: usize = 512;

    pub fn of(event: Event<'static>, facts: &DeviceFacts, id: &str) -> Event<'static> {
        let exceptions: Vec<Exception> = event
            .exception
            .iter()
            .map(|exception| Exception {
                ty: Self::kind(&exception.ty),
                stacktrace: exception.stacktrace.as_ref().map(|stack| Stacktrace {
                    frames: stack.frames.iter().map(Self::frame).collect(),
                    ..Default::default()
                }),
                ..Default::default()
            })
            .collect();
        let images = Self::images(&event.debug_meta.images, &exceptions);

        Event {
            event_id: event.event_id,
            timestamp: event.timestamp,
            level: event.level,
            platform: Cow::Borrowed("native"),
            release: Some(Cow::Owned(format!("folium@{}", facts.version))),
            environment: Some(Cow::Borrowed(if cfg!(debug_assertions) {
                "development"
            } else {
                "production"
            })),
            user: Some(User {
                id: Some(id.to_string()),
                ..Default::default()
            }),
            contexts: Self::contexts(facts, event.level),
            exception: exceptions.into(),
            debug_meta: Cow::Owned(DebugMeta {
                images,
                ..Default::default()
            }),
            ..Default::default()
        }
    }

    fn kind(written: &str) -> String {
        let plain = !written.is_empty()
            && written.len() <= 64
            && written
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_');
        if plain { written } else { "error" }.to_string()
    }

    fn frame(frame: &Frame) -> Frame {
        let filename = frame
            .abs_path
            .as_deref()
            .or(frame.filename.as_deref())
            .and_then(FramePath::clean);
        let function = frame
            .function
            .as_deref()
            .filter(|name| Self::is_code_name(name))
            .map(str::to_string);
        let own = filename.as_deref().is_some_and(FramePath::is_own)
            || function
                .as_deref()
                .is_some_and(|name| name.contains("folium_lib::") || name.starts_with("common::"));
        Frame {
            function,
            filename,
            lineno: frame.lineno,
            colno: frame.colno,
            instruction_addr: frame.instruction_addr,
            in_app: Some(own),
            ..Default::default()
        }
    }

    // A name of code has no folder separator, so no path passes as one.
    fn is_code_name(name: &str) -> bool {
        name.len() <= Self::LONGEST_NAME
            && name
                .chars()
                .all(|c| c.is_ascii_graphic() && c != '/' && c != '\\' || c == ' ')
    }

    // Only the files that a frame is in, which are all that the service needs to name it.
    fn images(images: &[DebugImage], exceptions: &[Exception]) -> Vec<DebugImage> {
        let addresses: Vec<u64> = exceptions
            .iter()
            .filter_map(|exception| exception.stacktrace.as_ref())
            .flat_map(|stack| &stack.frames)
            .filter_map(|frame| frame.instruction_addr.map(|address| address.0))
            .collect();
        let holds = |start: Addr, size: u64| {
            addresses
                .iter()
                .any(|address| *address >= start.0 && *address - start.0 < size)
        };
        images
            .iter()
            .filter_map(|image| match image {
                DebugImage::Symbolic(image) if holds(image.image_addr, image.image_size) => Some(
                    SymbolicDebugImage {
                        name: Self::file_name(&image.name),
                        arch: None,
                        image_addr: image.image_addr,
                        image_size: image.image_size,
                        image_vmaddr: image.image_vmaddr,
                        id: image.id,
                        code_id: None,
                        debug_file: None,
                    }
                    .into(),
                ),
                _ => None,
            })
            .collect()
    }

    fn file_name(path: &str) -> String {
        path.rsplit(['/', '\\'])
            .next()
            .unwrap_or_default()
            .to_string()
    }

    // The model of the device goes only with a crash.
    fn contexts(facts: &DeviceFacts, level: Level) -> Map<String, Context> {
        let model = facts.model.clone().filter(|_| level == Level::Fatal);
        Map::from([
            (
                "os".to_string(),
                OsContext {
                    name: Some(facts.system.clone()),
                    version: Some(facts.system_version.clone()),
                    ..Default::default()
                }
                .into(),
            ),
            (
                "device".to_string(),
                DeviceContext {
                    family: Some(facts.form.clone()),
                    model,
                    ..Default::default()
                }
                .into(),
            ),
        ])
    }
}
