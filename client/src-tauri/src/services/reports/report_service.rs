use std::borrow::Cow;
use std::future::Future;
use std::panic::Location;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};

use chrono::{NaiveDate, Utc};
use common::structs::{AppSettings, PageFault, UsageEvent};
use sentry::protocol::{DebugImage, DebugMeta, Event, Exception, Frame, Level, Stacktrace};
use sentry::{Envelope, Transport};
use tauri_plugin_curia::curia;
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

use super::{
    BoxKind, BoxTransport, CleanEvent, CrashHook, DeviceFacts, FramePath, HookFrames, Installation,
    PageReport, ReportBox, ReportKeys, ReportSender, ReportedPlaces, ReportingGuard, SendTimes,
    UsageReport, UsedDays,
};

// The one service of this process, set when the data folder is known.
static INSTALLED: OnceLock<Arc<ReportService>> = OnceLock::new();

// Makes the reports, puts them in the box, and sends them as the switches allow.
pub struct ReportService {
    installation: Installation,
    facts: DeviceFacts,
    waiting: ReportBox,
    transport: BoxTransport,
    places: ReportedPlaces,
    days: UsedDays,
    sender: ReportSender,
    crash_reports: AtomicBool,
    usage_data: AtomicBool,
    // Whether the saved switches were taken over. Before that, nothing is sent.
    followed: AtomicBool,
    // Rings when a usage event was written.
    written: Notify,
}

impl ReportService {
    // The most frames of one report, the newest of them.
    const FRAMES: usize = 100;

    pub fn new(data_dir: PathBuf, facts: DeviceFacts, keys: &ReportKeys) -> Self {
        let installation = Installation::new(data_dir.clone());
        // Read now, so that the panic hook never has to make and save one.
        installation.id();
        let waiting = ReportBox::new(data_dir.clone());
        Self {
            installation,
            facts,
            transport: BoxTransport::new(waiting.clone()),
            waiting,
            places: ReportedPlaces::new(data_dir.clone()),
            days: UsedDays::new(data_dir),
            sender: ReportSender::new(keys),
            crash_reports: AtomicBool::new(true),
            usage_data: AtomicBool::new(false),
            followed: AtomicBool::new(false),
            written: Notify::new(),
        }
    }

    // Also takes the panic hook. Only the first call of a process does anything.
    pub fn install(data_dir: PathBuf, keys: &ReportKeys) -> Arc<Self> {
        INSTALLED
            .get_or_init(|| {
                let service = Arc::new(Self::new(data_dir, DeviceFacts::current(), keys));
                CrashHook::install(service.clone());
                service
            })
            .clone()
    }

    pub fn installed() -> Option<Arc<Self>> {
        INSTALLED.get().cloned()
    }

    pub fn report_box(&self) -> &ReportBox {
        &self.waiting
    }

    // The one of this process, so that a new ID is also the ID of the next report.
    pub fn installation(&self) -> &Installation {
        &self.installation
    }

    // Takes over the saved switches. What waits of a kind that is off is deleted.
    pub fn follow(&self, settings: &AppSettings) {
        self.set_crash_reports(settings.crash_reports);
        self.usage_data
            .store(settings.usage_data == Some(true), Ordering::SeqCst);
        for kind in [BoxKind::Crash, BoxKind::Usage] {
            if !self.is_on(kind) {
                self.waiting.clear(kind);
            }
        }
        self.followed.store(true, Ordering::SeqCst);
    }

    // A change of the settings by the person. "Off" holds at once, also when the save fails.
    // "On" holds only once it is saved.
    pub async fn change<E>(
        &self,
        wanted: &AppSettings,
        save: impl Future<Output = Result<AppSettings, E>>,
    ) -> Result<AppSettings, E> {
        if !wanted.crash_reports {
            self.set_crash_reports(false);
            self.waiting.clear(BoxKind::Crash);
        }
        if wanted.usage_data != Some(true) {
            self.usage_data.store(false, Ordering::SeqCst);
            self.waiting.clear(BoxKind::Usage);
        }
        let saved = save.await?;
        self.follow(&saved);
        Ok(saved)
    }

    // The window is in front on this day. It is told once for each day.
    pub fn app_used(&self, day: NaiveDate) {
        self.days.once(day, || self.usage(UsageEvent::AppUsed));
    }

    // False when the event was not kept.
    pub fn usage(&self, event: UsageEvent) -> bool {
        let event = UsageReport::of(&event, &self.facts, &self.installation.id());
        self.keep_usage(&event)
    }

    // Keeps one usage event, a PostHog event as JSON, and sends it soon. False when it was not
    // kept.
    pub fn keep_usage(&self, event: &[u8]) -> bool {
        if !self.is_on(BoxKind::Usage) || !self.sender.takes(BoxKind::Usage) {
            return false;
        }
        if self.waiting.put(BoxKind::Usage, event).is_err() {
            curia::info!("a usage event could not be kept");
            return false;
        }
        self.written.notify_one();
        true
    }

    pub async fn send_waiting(&self) {
        if !self.followed.load(Ordering::SeqCst) {
            return;
        }
        self.sender
            .send_waiting(&self.waiting, |kind| self.is_on(kind))
            .await;
    }

    // Sends what waits until the app ends.
    pub async fn run(self: Arc<Self>, times: SendTimes, shutdown: CancellationToken) {
        let rounds = async {
            // A version that stops soon after each start would never send why it stops.
            if !self.waiting.holds_fatal() {
                tokio::time::sleep(times.first).await;
            }
            loop {
                self.send_waiting().await;
                tokio::select! {
                    _ = self.written.notified() => {}
                    _ = tokio::time::sleep(times.again) => {}
                }
            }
        };
        tokio::select! {
            _ = shutdown.cancelled() => {}
            _ = rounds => {}
        }
    }

    // While off, nothing new is written.
    pub fn set_crash_reports(&self, on: bool) {
        self.crash_reports.store(on, Ordering::SeqCst);
    }

    // Runs in the panic hook, so it must not panic or log. Never inlined: its frame is where
    // the two stacks differ, by which the frames of the hook are told.
    #[inline(never)]
    pub fn panicked(&self, location: Option<&Location<'_>>) {
        let Some(_guard) = self.begin() else {
            return;
        };
        let file = location.and_then(|at| FramePath::clean(at.file()));
        let (line, column) = location.map_or((0, 0), |at| (at.line(), at.column()));
        let place = format!("{}:{line}:{column}", file.as_deref().unwrap_or_default());
        if !self.places.first_on(&place, Utc::now().date_naive()) {
            return;
        }

        // Two calls on two lines.
        let first = sentry::integrations::backtrace::current_stacktrace();
        let second = sentry::integrations::backtrace::current_stacktrace();
        let mut frames = HookFrames::cut(
            first.map(|stack| stack.frames).unwrap_or_default(),
            second.map(|stack| stack.frames).unwrap_or_default(),
        );
        frames.drain(..frames.len().saturating_sub(Self::FRAMES));
        // The place that the compiler wrote is there also without debug data.
        if let Some(file) = file {
            frames.push(Self::place(file, line, Some(column)));
        }
        let images = sentry::integrations::debug_images::debug_images();
        self.write(Level::Fatal, "panic", frames, images);
    }

    // An error that Folium logged at this line. Its words and fields are not taken.
    pub fn logged_error(&self, file: &str, line: u32) {
        let Some(file) = FramePath::clean(file).filter(|file| FramePath::is_own(file)) else {
            return;
        };
        let Some(_guard) = self.begin() else {
            return;
        };
        if !self
            .places
            .first_on(&format!("{file}:{line}"), Utc::now().date_naive())
        {
            return;
        }
        let frames = vec![Self::place(file, line, None)];
        self.write(Level::Error, "error", frames, Vec::new());
    }

    // An error that nothing caught in the page. Its words never reach this process.
    pub fn page_fault(&self, fault: &PageFault) {
        let mut frames: Vec<Frame> = fault
            .frames
            .iter()
            .filter_map(PageReport::frame)
            .take(Self::FRAMES)
            .collect();
        let Some(newest) = frames.first() else {
            return;
        };
        // A built script has few lines, so the column is part of the place.
        let place = format!(
            "{}:{}:{}",
            newest.filename.as_deref().unwrap_or_default(),
            newest.lineno.unwrap_or_default(),
            newest.colno.unwrap_or_default()
        );
        let Some(_guard) = self.begin() else {
            return;
        };
        if !self.places.first_on(&place, Utc::now().date_naive()) {
            return;
        }
        // A report holds the oldest call first.
        frames.reverse();
        let kind = PageReport::kind(&fault.kind);
        self.write(Level::Error, kind, frames, Vec::new());
    }

    fn is_on(&self, kind: BoxKind) -> bool {
        match kind {
            BoxKind::Crash => self.crash_reports.load(Ordering::SeqCst),
            BoxKind::Usage => self.usage_data.load(Ordering::SeqCst),
        }
    }

    fn begin(&self) -> Option<ReportingGuard> {
        if !self.is_on(BoxKind::Crash) || !self.sender.takes(BoxKind::Crash) {
            return None;
        }
        ReportingGuard::enter()
    }

    fn place(file: String, line: u32, column: Option<u32>) -> Frame {
        Frame {
            filename: Some(file),
            lineno: Some(u64::from(line)),
            colno: column.map(u64::from),
            ..Default::default()
        }
    }

    fn write(&self, level: Level, kind: &str, frames: Vec<Frame>, images: Vec<DebugImage>) {
        let event = Event {
            level,
            exception: vec![Exception {
                ty: kind.to_string(),
                stacktrace: Some(Stacktrace {
                    frames,
                    ..Default::default()
                }),
                ..Default::default()
            }]
            .into(),
            debug_meta: Cow::Owned(DebugMeta {
                images,
                ..Default::default()
            }),
            ..Default::default()
        };
        // Not waited for: a panic while the ID is renewed would hang. The report is lost then.
        let Some(id) = self.installation.try_id() else {
            return;
        };
        let clean = CleanEvent::of(event, &self.facts, &id);
        self.transport.send_envelope(Envelope::from(clean));
    }
}
