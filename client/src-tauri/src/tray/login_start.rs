use tauri_plugin_curia::curia;

use super::LoginItem;

// The setting to start at a sign-in. The entry of the system says whether it is on.
pub struct LoginStart<'a, L: LoginItem> {
    item: &'a L,
}

impl<'a, L: LoginItem> LoginStart<'a, L> {
    pub fn new(item: &'a L) -> Self {
        Self { item }
    }

    // At each start: a moved or renamed program takes its entry along. An entry that is off
    // stays off.
    pub fn refresh(&self) -> Result<(), anyhow::Error> {
        match self.item.is_on()? {
            true => self.item.set(true),
            false => Ok(()),
        }
    }

    pub fn follow(&self, wanted: bool) -> Result<(), anyhow::Error> {
        match self.item.is_on() {
            Ok(on) if on == wanted => Ok(()),
            // The settings are saved as a whole, and off here can be a change of another one.
            Err(e) if !wanted => {
                curia::warn!("the login entry was not read", { "error": e.to_string() });
                Ok(())
            }
            _ => self.item.set(wanted),
        }
    }
}
