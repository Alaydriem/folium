use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};

use keyring_core::{Entry, Error};
use parking_lot::Mutex;

// The git token of each repo. `Memory`, `Locked` and `LockedAtFirst` are for tests.
pub enum TokenStore {
    // The keyring of the system, under this service name.
    Keyring(String),
    Memory(Mutex<HashMap<String, String>>),
    // As a device that was not unlocked since its start.
    Locked,
    // As a device that is unlocked after some reads.
    LockedAtFirst(AtomicU32, Mutex<HashMap<String, String>>),
}

impl TokenStore {
    // The default store of `keyring_core` must be set before the first use.
    pub fn keyring(service: String) -> Self {
        Self::Keyring(service)
    }

    pub fn memory() -> Self {
        Self::Memory(Mutex::new(HashMap::new()))
    }

    pub fn locked() -> Self {
        Self::Locked
    }

    pub fn get(&self, repo_id: &str) -> Result<Option<String>, anyhow::Error> {
        match self {
            Self::Keyring(service) => match Self::entry(service, repo_id)?.get_password() {
                Ok(token) => Ok(Some(token)),
                Err(Error::NoEntry) => Ok(None),
                Err(e) => Err(Self::fault(&e)),
            },
            Self::Memory(tokens) => Ok(tokens.lock().get(repo_id).cloned()),
            Self::LockedAtFirst(refusals, tokens) => {
                let refused =
                    refusals.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1));
                match refused {
                    Ok(_) => Err(anyhow::anyhow!("the keyring is locked")),
                    Err(_) => Ok(tokens.lock().get(repo_id).cloned()),
                }
            }
            Self::Locked => Err(anyhow::anyhow!("the keyring is locked")),
        }
    }

    pub fn set(&self, repo_id: &str, token: &str) -> Result<(), anyhow::Error> {
        match self {
            Self::Keyring(service) => Self::entry(service, repo_id)?
                .set_password(token)
                .map_err(|e| Self::fault(&e)),
            Self::Memory(tokens) | Self::LockedAtFirst(_, tokens) => {
                tokens.lock().insert(repo_id.to_string(), token.to_string());
                Ok(())
            }
            Self::Locked => Err(anyhow::anyhow!("the keyring is locked")),
        }
    }

    pub fn delete(&self, repo_id: &str) -> Result<(), anyhow::Error> {
        match self {
            Self::Keyring(service) => match Self::entry(service, repo_id)?.delete_credential() {
                Ok(()) | Err(Error::NoEntry) => Ok(()),
                Err(e) => Err(Self::fault(&e)),
            },
            Self::Memory(tokens) | Self::LockedAtFirst(_, tokens) => {
                tokens.lock().remove(repo_id);
                Ok(())
            }
            Self::Locked => Err(anyhow::anyhow!("the keyring is locked")),
        }
    }

    // The name that the keyring plugin gave each entry. Another one would lose the stored tokens.
    fn entry(service: &str, repo_id: &str) -> Result<Entry, anyhow::Error> {
        let user = format!("{service}/{repo_id}/password");
        Self::system_entry(service, &user).map_err(|e| Self::fault(&e))
    }

    // A sync can run while the phone is locked. The token never goes to another device.
    #[cfg(target_os = "ios")]
    fn system_entry(service: &str, user: &str) -> Result<Entry, Error> {
        let policy = HashMap::from([("access-policy", "after-first-unlock-this-device-only")]);
        Entry::new_with_modifiers(service, user, &policy)
    }

    #[cfg(not(target_os = "ios"))]
    fn system_entry(service: &str, user: &str) -> Result<Entry, Error> {
        Entry::new(service, user)
    }

    // Some of these errors hold the bytes of the token, so only the text goes on.
    fn fault(error: &Error) -> anyhow::Error {
        anyhow::anyhow!("keyring: {error}")
    }
}
