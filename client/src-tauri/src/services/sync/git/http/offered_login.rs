use std::cell::RefCell;

use common::structs::sync::backend::Credentials;

use crate::services::sync::git::remote_auth::RemoteAuth;

thread_local! {
    static OFFERED: RefCell<Credentials> = RefCell::new(Credentials::default());
}

// The credentials of the network call on this thread. git2 gives a transport no way to reach the
// credentials callback of its remote, and each network call has a thread of its own.
pub(crate) struct OfferedLogin;

impl OfferedLogin {
    pub fn offer(credentials: &Credentials) {
        OFFERED.with_borrow_mut(|offered| *offered = credentials.clone());
    }

    pub fn answer(url: &str, user: Option<&str>) -> Option<(String, String)> {
        OFFERED.with_borrow(|offered| RemoteAuth::login(offered, url, user))
    }
}
