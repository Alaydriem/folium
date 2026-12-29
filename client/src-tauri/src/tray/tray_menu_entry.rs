use super::TrayAction;

// One line of the menu of the icon.
pub struct TrayMenuEntry {
    pub id: &'static str,
    pub label: &'static str,
    pub action: TrayAction,
}

impl TrayMenuEntry {
    pub(super) const fn new(id: &'static str, label: &'static str, action: TrayAction) -> Self {
        Self { id, label, action }
    }
}
