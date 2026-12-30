use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::ScreenArea;
use crate::services::files::AtomicFile;

// Where the window is and how large, in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct WindowPlace {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

impl WindowPlace {
    const BAR_SEEN: i64 = 100;
    const BAR_HEIGHT: u32 = 40;

    // The place as it fits these screens. None when too little of the title bar is on one to take
    // the window with the mouse.
    pub fn on(self, screens: &[ScreenArea]) -> Option<WindowPlace> {
        let held = screens.iter().any(|screen| {
            Self::shared(self.x, self.width, screen.x, screen.width) >= Self::BAR_SEEN
                && Self::shared(self.y, Self::BAR_HEIGHT, screen.y, screen.height)
                    >= i64::from(Self::BAR_HEIGHT)
        });
        if !held {
            return None;
        }
        let screen = screens.iter().max_by_key(|screen| self.area_on(screen))?;
        Some(WindowPlace {
            width: self.width.min(screen.width),
            height: self.height.min(screen.height),
            ..self
        })
    }

    fn area_on(self, screen: &ScreenArea) -> i64 {
        Self::shared(self.x, self.width, screen.x, screen.width).max(0)
            * Self::shared(self.y, self.height, screen.y, screen.height).max(0)
    }

    // The place to keep when the window is now at `now`. A maximized window keeps the place and
    // size that it goes back to, moved along when the window fills another screen.
    pub fn followed_by(self, now: WindowPlace) -> WindowPlace {
        if !now.maximized {
            return now;
        }
        let (x, y) = if self.middle_is_in(now) {
            (self.x, self.y)
        } else {
            (
                Self::centred(now.x, now.width, self.width),
                Self::centred(now.y, now.height, self.height),
            )
        };
        WindowPlace {
            x,
            y,
            maximized: true,
            ..self
        }
    }

    fn middle_is_in(self, other: WindowPlace) -> bool {
        let x = i64::from(self.x) + i64::from(self.width / 2) - i64::from(other.x);
        let y = i64::from(self.y) + i64::from(self.height / 2) - i64::from(other.y);
        (0..i64::from(other.width)).contains(&x) && (0..i64::from(other.height)).contains(&y)
    }

    // Where a line of `length` starts in the middle of the other, never before its start.
    fn centred(other: i32, other_length: u32, length: u32) -> i32 {
        let space = other_length.saturating_sub(length) / 2;
        other.saturating_add_unsigned(space)
    }

    pub fn read(file: &Path) -> Option<WindowPlace> {
        serde_json::from_slice(&fs::read(file).ok()?).ok()
    }

    pub fn write(self, file: &Path) -> Result<(), anyhow::Error> {
        if let Some(folder) = file.parent() {
            fs::create_dir_all(folder)?;
        }
        AtomicFile::write(file, &serde_json::to_vec(&self)?)
    }

    // How many pixels two lines on one axis have in common.
    fn shared(start: i32, length: u32, other: i32, other_length: u32) -> i64 {
        let end = i64::from(start) + i64::from(length);
        let other_end = i64::from(other) + i64::from(other_length);
        end.min(other_end) - i64::from(start.max(other))
    }
}
