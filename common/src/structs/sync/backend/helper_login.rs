use super::Credentials;

// What a credential helper answered for one address. It stays in memory. It has no debug print,
// because an address can hold a login.
#[derive(Clone)]
pub struct HelperLogin {
    pub address: String,
    pub credentials: Credentials,
}
