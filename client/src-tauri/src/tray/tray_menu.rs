use super::{StuckLine, TrayAction, TrayMenuEntry};

pub struct TrayMenu;

impl TrayMenu {
    // The line that is there while a repo stands still.
    const STUCK: &str = "stuck";

    pub const ENTRIES: [TrayMenuEntry; 3] = [
        TrayMenuEntry::new("open", "Open Folium", TrayAction::Open),
        TrayMenuEntry::new("sync", "Sync now", TrayAction::SyncNow),
        TrayMenuEntry::new("quit", "Quit", TrayAction::Quit),
    ];

    // What stands in the place of "Sync now" while all sync is off.
    const PAUSED: &str = "Sync of all notebooks is off";

    // The lines of the menu: the id and the words of each, and whether it can be chosen.
    pub fn items(line: Option<&StuckLine>, paused: bool) -> Vec<(&'static str, String, bool)> {
        let stuck = line.map(|line| (Self::STUCK, line.text.clone(), true));
        let entries = Self::ENTRIES.iter().map(|entry| {
            let off = paused && entry.action == TrayAction::SyncNow;
            let label = if off { Self::PAUSED } else { entry.label };
            (entry.id, label.to_string(), !off)
        });
        stuck.into_iter().chain(entries).collect()
    }

    pub fn action(id: &str) -> Option<TrayAction> {
        if id == Self::STUCK {
            return Some(TrayAction::OpenStuck);
        }
        Self::ENTRIES
            .iter()
            .find(|entry| entry.id == id)
            .map(|entry| entry.action)
    }

    #[cfg(desktop)]
    pub(super) fn build(
        app: &tauri::AppHandle,
        line: Option<&StuckLine>,
        paused: bool,
    ) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
        use tauri::menu::{Menu, MenuItem};

        let menu = Menu::new(app)?;
        for (id, label, enabled) in Self::items(line, paused) {
            // One `&` marks a key of the menu, and two show one.
            let label = label.replace('&', "&&");
            let item = MenuItem::with_id(app, id, label, enabled, None::<&str>)?;
            menu.append(&item)?;
        }
        Ok(menu)
    }
}
