use std::ffi::OsStr;

use super::Background;

// A start by the login entry of the system.
pub struct SignIn;

impl SignIn {
    // The login entry gives this to the program.
    pub const ARGUMENT: &str = "--signed-in";

    pub fn started<I: IntoIterator<Item = S>, S: AsRef<OsStr>>(arguments: I) -> bool {
        arguments
            .into_iter()
            .skip(1)
            .any(|argument| argument.as_ref() == Self::ARGUMENT)
    }

    // The window stays away only when the icon can bring it back.
    pub fn stays_hidden(signed_in: bool, background: &Background, keep_running: bool) -> bool {
        signed_in && background.stays(keep_running)
    }
}
