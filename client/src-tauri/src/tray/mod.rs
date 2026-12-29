mod background;
mod login_entry;
mod login_item;
mod login_start;
mod other_program;
mod quit_watch;
mod said_line;
mod session_round;
mod session_save;
mod session_wait;
mod sign_in;
mod stuck_line;
mod tray_menu;
mod tray_menu_entry;

#[cfg(desktop)]
mod autostart_item;
#[cfg(windows)]
mod power_watch;
#[cfg(windows)]
mod session_end;
#[cfg(all(windows, feature = "test-instance"))]
mod test_menu;

// What a person can ask of the icon by the clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayAction {
    Open,
    SyncNow,
    OpenStuck,
    Quit,
}

#[cfg(desktop)]
pub use autostart_item::AutostartItem;
pub use background::Background;
pub use login_entry::LoginEntry;
pub use login_item::LoginItem;
pub use login_start::LoginStart;
pub use other_program::OtherProgram;
#[cfg(windows)]
pub use power_watch::PowerWatch;
pub use quit_watch::QuitWatch;
pub use said_line::SaidLine;
#[cfg(windows)]
pub use session_end::SessionEnd;
pub use session_save::SessionSave;
pub use session_wait::SessionWait;
pub use sign_in::SignIn;
pub use stuck_line::StuckLine;
pub use tray_menu::TrayMenu;
pub use tray_menu_entry::TrayMenuEntry;
