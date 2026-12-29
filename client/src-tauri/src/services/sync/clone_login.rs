use super::git::Redactor;

// How a clone signs in, which decides what a refused login says.
pub enum CloneLogin {
    SshKey,
    Token,
    Nothing,
}

impl CloneLogin {
    // `token` is what the person typed beside the address. A name alone in the address is a token
    // only when it looks like one.
    pub fn of(url: &str, token: Option<&str>) -> Self {
        if Self::is_ssh(url) {
            return Self::SshKey;
        }
        let (_, user, password) = Redactor::split(url);
        let in_address =
            password.is_some() || user.is_some_and(|user| Redactor::looks_like_token(&user));
        if in_address || token.is_some_and(|token| !token.is_empty()) {
            Self::Token
        } else {
            Self::Nothing
        }
    }

    // `ssh://...`, or the short form `user@host:path`. One letter before the colon is a drive.
    fn is_ssh(url: &str) -> bool {
        if let Some((scheme, _)) = url.split_once("://") {
            return scheme.to_ascii_lowercase().contains("ssh");
        }
        url.split_once(':')
            .is_some_and(|(host, _)| host.len() > 1 && !host.contains(['/', '\\']))
    }

    pub fn refusal(&self) -> &'static str {
        match self {
            Self::SshKey => {
                "The server did not accept an SSH key. Load a key that can see this repository into \
                 your SSH agent and try again."
            }
            Self::Token => "The server refused the access token. Check the token and try again.",
            Self::Nothing => "This repository needs an access token.",
        }
    }
}
