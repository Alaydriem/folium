use common::structs::sync::backend::HelperLogin;

// What the looks of one repo know about its login. It stays in memory.
#[derive(Default)]
pub(crate) struct QuietLogin {
    // What a credential helper gave to the last good sync.
    pub kept: Option<HelperLogin>,
    // The server asked for a login and there was none, so a look would only be refused.
    pub wanted: bool,
}
