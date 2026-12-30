use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use parking_lot::Mutex;
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent};
use tauri_plugin_curia::curia;

use super::{ScreenArea, WindowPlace};

// Puts the window where it was, and writes down where it goes.
pub struct PlaceKeeper {
    window: WebviewWindow,
    file: PathBuf,
    kept: Mutex<Option<WindowPlace>>,
    written: Mutex<Option<WindowPlace>>,
    turn: AtomicU64,
}

impl PlaceKeeper {
    const FILE: &str = "window.json";
    // The system says that a window moved before it says that it is maximized, so the window is
    // asked only after a short rest.
    const REST: Duration = Duration::from_millis(200);
    const WRITE_AFTER: Duration = Duration::from_secs(1);

    pub fn new(window: WebviewWindow, data_dir: &Path) -> Arc<Self> {
        Arc::new(Self {
            window,
            file: data_dir.join(Self::FILE),
            kept: Mutex::new(None),
            written: Mutex::new(None),
            turn: AtomicU64::new(0),
        })
    }

    // For a window that is not shown yet.
    pub fn restore(&self) {
        let read = WindowPlace::read(&self.file);
        let place = read.and_then(|place| place.on(&self.screens()));
        if let Some(place) = place {
            let placed = self
                .window
                .set_position(PhysicalPosition::new(place.x, place.y))
                .and_then(|()| {
                    self.window
                        .set_size(PhysicalSize::new(place.width, place.height))
                })
                .and_then(|()| match place.maximized {
                    true => self.window.maximize(),
                    false => Ok(()),
                });
            if placed.is_err() {
                curia::warn!("the window did not take its place");
            }
        }
        // With no place in the file, a window that is maximized at once still has a size to keep.
        *self.kept.lock() = place.or_else(|| self.now());
        // A window that is never seen then writes nothing over the place in the file.
        let kept = *self.kept.lock();
        *self.written.lock() = kept;
    }

    pub fn watch(self: &Arc<Self>) {
        let keeper = self.clone();
        self.window.on_window_event(move |event| match event {
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => keeper.changed(),
            WindowEvent::CloseRequested { .. } => keeper.keep_now(),
            _ => {}
        });
    }

    pub fn keep_now(&self) {
        self.note();
        self.save();
    }

    // Only the last of a row of changes is noted and written.
    fn changed(self: &Arc<Self>) {
        let turn = self.turn.fetch_add(1, Ordering::SeqCst) + 1;
        let keeper = self.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Self::REST).await;
            if keeper.turn.load(Ordering::SeqCst) != turn {
                return;
            }
            keeper.note();
            tokio::time::sleep(Self::WRITE_AFTER - Self::REST).await;
            if keeper.turn.load(Ordering::SeqCst) == turn {
                keeper.save();
            }
        });
    }

    // A window that is minimized or hidden is not where the person put it.
    fn note(&self) {
        if !self.window.is_visible().unwrap_or(false) || self.window.is_minimized().unwrap_or(true)
        {
            return;
        }
        // Asked before the lock: the answer comes from the main thread, which may want the lock.
        let Some(now) = self.now() else {
            return;
        };
        let mut kept = self.kept.lock();
        *kept = Some(kept.map_or(now, |kept| kept.followed_by(now)));
    }

    fn save(&self) {
        let mut written = self.written.lock();
        let kept = *self.kept.lock();
        let Some(place) = kept.filter(|place| *written != Some(*place)) else {
            return;
        };
        match place.write(&self.file) {
            Ok(()) => *written = Some(place),
            Err(_) => curia::warn!("the place of the window was not written"),
        }
    }

    fn now(&self) -> Option<WindowPlace> {
        let position = self.window.outer_position().ok()?;
        let size = self.window.inner_size().ok()?;
        Some(WindowPlace {
            x: position.x,
            y: position.y,
            width: size.width,
            height: size.height,
            maximized: self.window.is_maximized().ok()?,
        })
    }

    fn screens(&self) -> Vec<ScreenArea> {
        self.window
            .available_monitors()
            .unwrap_or_default()
            .iter()
            .map(|monitor| ScreenArea {
                x: monitor.position().x,
                y: monitor.position().y,
                width: monitor.size().width,
                height: monitor.size().height,
            })
            .collect()
    }
}
