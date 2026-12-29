use std::sync::Arc;

use common::structs::sync::backend::{Credentials, HelperLogin};
use git2::{Config, Cred, CredentialType, ErrorClass, ErrorCode, RemoteCallbacks};
use parking_lot::Mutex;

use super::credential_helper::CredentialHelper;
use super::http::OfferedLogin;
use crate::services::sync::RemoteAddress;

// Answers the remote's questions about who is asking. Each way is tried once, so a refused
// password ends in an error and not in a loop.
pub(crate) struct RemoteAuth<'a> {
    credentials: &'a Credentials,
    config: Option<Config>,
    token_tried: bool,
    agent_tried: bool,
    helper_tried: bool,
    // Only what is here already: no helper and no key agent.
    quiet: bool,
    answered: Option<Arc<Mutex<Option<HelperLogin>>>>,
}

impl<'a> RemoteAuth<'a> {
    pub fn callbacks(credentials: &'a Credentials, config: Option<Config>) -> RemoteCallbacks<'a> {
        Self::made(Self::new(credentials, config))
    }

    // As `callbacks`, and what a credential helper answers goes into `answered`.
    pub fn recording(
        credentials: &'a Credentials,
        config: Option<Config>,
        answered: Arc<Mutex<Option<HelperLogin>>>,
    ) -> RemoteCallbacks<'a> {
        let mut auth = Self::new(credentials, config);
        auth.answered = Some(answered);
        Self::made(auth)
    }

    // For a look: nothing is started and nobody is asked.
    pub fn quiet(credentials: &'a Credentials) -> RemoteCallbacks<'a> {
        let mut auth = Self::new(credentials, None);
        auth.quiet = true;
        Self::made(auth)
    }

    fn new(credentials: &'a Credentials, config: Option<Config>) -> Self {
        Self {
            credentials,
            config,
            token_tried: false,
            agent_tried: false,
            helper_tried: false,
            quiet: false,
            answered: None,
        }
    }

    fn made(mut auth: Self) -> RemoteCallbacks<'a> {
        OfferedLogin::offer(auth.credentials);
        let mut callbacks = RemoteCallbacks::new();
        callbacks.credentials(move |url, user, allowed| auth.answer(url, user, allowed));
        callbacks
    }

    fn answer(
        &mut self,
        url: &str,
        user: Option<&str>,
        allowed: CredentialType,
    ) -> Result<Cred, git2::Error> {
        if allowed.contains(CredentialType::USERNAME) {
            return Cred::username(user.unwrap_or("git"));
        }
        let desktop = !self.quiet && !cfg!(any(target_os = "android", target_os = "ios"));
        if allowed.contains(CredentialType::SSH_KEY) && desktop && !self.agent_tried {
            self.agent_tried = true;
            return Cred::ssh_key_from_agent(user.unwrap_or("git"));
        }
        if allowed.contains(CredentialType::USER_PASS_PLAINTEXT) {
            if !self.token_tried
                && let Some((name, token)) = Self::login(self.credentials, url, user)
            {
                self.token_tried = true;
                return Cred::userpass_plaintext(&name, &token);
            }
            if desktop && !self.helper_tried && RemoteAddress::origin(url).is_some() {
                self.helper_tried = true;
                let found = self
                    .config
                    .as_ref()
                    .and_then(|config| CredentialHelper::lookup(config, url));
                if let Some((name, password)) = found {
                    if let Some(answered) = &self.answered {
                        *answered.lock() = Some(HelperLogin {
                            address: url.to_string(),
                            credentials: Credentials {
                                username: Some(name.clone()),
                                token: Some(password.clone()),
                            },
                        });
                    }
                    return Cred::userpass_plaintext(&name, &password);
                }
            }
        }
        Err(git2::Error::new(
            ErrorCode::Auth,
            ErrorClass::Http,
            "no credential was accepted",
        ))
    }

    // The name and the token for this address, when it may have them.
    pub fn login(
        credentials: &Credentials,
        url: &str,
        user: Option<&str>,
    ) -> Option<(String, String)> {
        let token = credentials.token.clone()?;
        let name = credentials.username.as_deref().or(user).unwrap_or("git");
        Self::may_send_secret(url).then(|| (name.to_string(), token))
    }

    // Plain HTTP would send it in the clear, unless it does not leave this device. An address
    // with two readings could name one server here and reach another.
    pub fn may_send_secret(url: &str) -> bool {
        RemoteAddress::origin(url).is_some_and(|(scheme, host, _)| {
            scheme != "http" || matches!(host.as_str(), "127.0.0.1" | "localhost" | "[::1]")
        })
    }
}
