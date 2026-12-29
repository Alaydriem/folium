#[cfg(desktop)]
use super::AutostartItem;
use super::LoginItem;

// The login entry of this copy of Folium. Only the installed app has one: a test build and a
// development build share its name, and would write over it.
pub enum LoginEntry {
    #[cfg(desktop)]
    System(AutostartItem),
    Absent,
}

impl LoginEntry {
    const INSTALLED: &str = "com.alaydriem.folium";

    pub fn owns_entry(identifier: &str, development: bool) -> bool {
        identifier == Self::INSTALLED && !development
    }

    #[cfg(desktop)]
    pub(crate) fn of(handle: &tauri::AppHandle) -> Self {
        match Self::owns_entry(&handle.config().identifier, cfg!(debug_assertions)) {
            true => Self::System(AutostartItem::new(handle.clone())),
            false => Self::Absent,
        }
    }
}

impl LoginItem for LoginEntry {
    fn is_on(&self) -> Result<bool, anyhow::Error> {
        match self {
            #[cfg(desktop)]
            Self::System(item) => item.is_on(),
            Self::Absent => Ok(false),
        }
    }

    fn set(&self, on: bool) -> Result<(), anyhow::Error> {
        match self {
            #[cfg(desktop)]
            Self::System(item) => item.set(on),
            Self::Absent if on => Err(anyhow::anyhow!(
                "This copy of Folium cannot start by itself."
            )),
            Self::Absent => Ok(()),
        }
    }
}
