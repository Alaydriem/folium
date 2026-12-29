use std::path::PathBuf;

use reqwest::Url;

use super::git::Redactor;

// The one reading of the address of a remote. An address that two readers could take in two ways
// has no reading here. No error text holds the address.
pub(crate) struct RemoteAddress;

impl RemoteAddress {
    const LOGIN: &'static str = "The address holds a login or a token. Take it out, and use \
         Access token for the token.";
    const UNCLEAR: &'static str = "That is not an address.";

    // Scheme, host and port. A path on this device has no host. None for an address that can be
    // read in two ways, or that is none.
    pub fn origin(address: &str) -> Option<(String, String, u16)> {
        let file = || Some(("file".to_string(), String::new(), 0));
        if let Some((scheme, rest)) = address.split_once("://") {
            let scheme = scheme.to_ascii_lowercase();
            let port = match scheme.as_str() {
                "http" => 80,
                "https" => 443,
                "ssh" => 22,
                "git" => 9418,
                "file" => return file(),
                _ => return None,
            };
            // Some readers end the host at `?` or `#` and others do not, so neither may be in it.
            let authority = rest.split('/').next()?;
            return Self::host_and_port(authority, port).map(|(host, port)| (scheme, host, port));
        }
        // A single letter before the colon is a drive.
        let scp = address
            .split_once(':')
            .filter(|(before, _)| before.len() > 1);
        let Some((authority, path)) = scp else {
            return file();
        };
        // A slash before the colon makes a path, unless there is a user as well: then it is
        // not clear which of the two it is.
        if authority.contains(['/', '\\']) {
            return file().filter(|_| !authority.contains('@'));
        }
        let (host, _) = Self::host_and_port(authority, 22)?;
        let web = ["http", "https", "ssh", "git", "file"].contains(&host.as_str());
        (!web && !path.is_empty()).then(|| ("ssh".to_string(), host, 22))
    }

    // The folder that an address names, when it names one on this device and no server.
    pub fn folder(address: &str) -> Option<PathBuf> {
        if !Self::origin(address).is_some_and(|(scheme, _, _)| scheme == "file") {
            return None;
        }
        match address.starts_with("file://") {
            true => Url::parse(address).ok()?.to_file_path().ok(),
            false => Some(PathBuf::from(address)),
        }
    }

    // The address of a clone or of a remote, in the form that is used.
    pub fn readable(raw: &str) -> Result<String, anyhow::Error> {
        let address = raw.trim();
        let origin = Self::origin(address).filter(|_| !address.chars().any(char::is_control));
        let Some((scheme, _, _)) = origin else {
            anyhow::bail!(Self::UNCLEAR);
        };
        // A path on this device may hold spaces and backslashes.
        let on_server = scheme != "file";
        if on_server && address.contains(|c: char| c.is_whitespace() || c == '\\') {
            anyhow::bail!(Self::UNCLEAR);
        }
        Ok(match address.split_once("://") {
            Some((scheme, rest)) => format!("{}://{rest}", scheme.to_ascii_lowercase()),
            None => address.to_string(),
        })
    }

    // The address as it is saved, or why it cannot be.
    pub fn check(raw: &str) -> Result<String, anyhow::Error> {
        if raw.trim().is_empty() {
            anyhow::bail!("Type the address of the repository.");
        }
        // A web client reads a backslash as a slash, so the search for a login does too.
        if Self::holds_login(&raw.trim().replace('\\', "/")) {
            anyhow::bail!(Self::LOGIN);
        }
        Self::readable(raw)
    }

    // The address without anything that could be a secret.
    pub fn shown(address: &str) -> String {
        if !Self::holds_login(address) {
            return address.to_string();
        }
        let (scheme, rest) = match address.split_once("://") {
            Some((scheme, rest)) => (format!("{scheme}://"), rest),
            None => (String::new(), address),
        };
        let rest = rest.split(['?', '#']).next().unwrap_or_default();
        let (authority, path) = rest.split_at(rest.find('/').unwrap_or(rest.len()));
        // A password with a slash in it puts the `@` behind the first part.
        let rest = match authority.contains(':') && path.contains('@') {
            true => rest.rsplit('@').next().unwrap_or_default().to_string(),
            false => format!("{}{path}", authority.rsplit('@').next().unwrap_or_default()),
        };
        format!("{scheme}{rest}")
    }

    // Whether both addresses reach the same server in the same way.
    pub fn same_server(one: &str, other: &str) -> bool {
        Self::origin(one).is_some_and(|origin| Self::origin(other) == Some(origin))
    }

    pub fn holds_login(address: &str) -> bool {
        let secret = |user: &str| user.contains(':') || Redactor::looks_like_token(user);
        let Some((scheme, rest)) = address.split_once("://") else {
            let first = address.split('/').next().unwrap_or_default();
            return first.rsplit_once('@').is_some_and(|(user, _)| secret(user));
        };
        let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
        let user = authority.rsplit_once('@').map(|(user, _)| user);
        if scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https") {
            return rest.contains(['@', '?', '#']);
        }
        user.is_some_and(secret)
    }

    // `[user@]host[:port]` with plain letters only in the host.
    fn host_and_port(authority: &str, port: u16) -> Option<(String, u16)> {
        let host = match authority.split_once('@') {
            Some((user, host)) => {
                let odd = |c: char| c.is_whitespace() || c.is_control() || "\\?#".contains(c);
                if user.contains(odd) {
                    return None;
                }
                host
            }
            None => authority,
        };
        let (name, after) = match host.strip_prefix('[') {
            Some(v6) => {
                let (inner, after) = v6.split_once(']')?;
                let plain = |c: char| c.is_ascii_hexdigit() || c == ':' || c == '.';
                if inner.is_empty() || !inner.chars().all(plain) {
                    return None;
                }
                (&host[..inner.len() + 2], after)
            }
            None => {
                let (name, after) = host.split_at(host.find(':').unwrap_or(host.len()));
                let plain = |c: char| c.is_ascii_alphanumeric() || "-._".contains(c);
                if name.is_empty() || !name.chars().all(plain) {
                    return None;
                }
                (name, after)
            }
        };
        let port = match after.strip_prefix(':') {
            Some(digits) if digits.bytes().all(|b| b.is_ascii_digit()) => digits.parse().ok()?,
            Some(_) => return None,
            None if after.is_empty() => port,
            None => return None,
        };
        Some((name.to_ascii_lowercase(), port))
    }
}
