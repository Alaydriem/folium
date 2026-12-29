use crate::services::sync::RemoteAddress;

// The form of a remote address that may leave the phone. It lets through what is plainly an
// address, and does not search the rest for tokens.
pub(crate) struct BackupAddress;

impl BackupAddress {
    // How the tokens of GitHub and GitLab begin.
    const PREFIXES: [&'static str; 11] = [
        "ghp_",
        "gho_",
        "ghu_",
        "ghs_",
        "ghr_",
        "github_pat_",
        "glpat-",
        "gldt-",
        "glptt-",
        "glrt-",
        "glcbt-",
    ];
    // The mixed word rule: a word of this length whose letters and digits take turns this often
    // is taken for a secret. A name such as `notes2024january` takes two turns.
    const MIXED_LENGTH: usize = 20;
    const MIXED_TURNS: usize = 4;
    // What a part of a path, or a user name, never holds. A `%` that is left after decoding was
    // encoded twice.
    const MARKS: &'static str = ";=&,?#@:%\\";

    // None for an address that stays on this phone: a folder on the disk, or anything that is
    // not scheme, host, port and a path of ordinary parts.
    pub fn of(address: &str) -> Option<String> {
        let shown = RemoteAddress::shown(address.trim());
        let (scheme, _, _) = RemoteAddress::origin(&shown)?;
        if scheme == "file" {
            return None;
        }
        let (authority, path) = match shown.split_once("://") {
            Some((_, rest)) => rest.split_at(rest.find('/').unwrap_or(rest.len())),
            None => shown.split_once(':')?,
        };
        if let Some((user, _)) = authority.rsplit_once('@')
            && !Self::is_ordinary(user)
        {
            return None;
        }
        if !Self::decoded(path)?.split('/').all(Self::is_ordinary) {
            return None;
        }
        RemoteAddress::readable(&shown).ok()
    }

    fn is_ordinary(part: &str) -> bool {
        !part.contains(|c: char| c.is_control() || Self::MARKS.contains(c))
            && !Self::starts_like_a_token(part)
            && !part
                .split(|c: char| !c.is_alphanumeric())
                .any(Self::is_mixed_word)
    }

    // At the start of the part, or after a mark such as `-`.
    fn starts_like_a_token(part: &str) -> bool {
        let part = part.to_ascii_lowercase();
        Self::PREFIXES.iter().any(|prefix| {
            part.match_indices(prefix)
                .any(|(at, _)| !part[..at].ends_with(|c: char| c.is_alphanumeric()))
        })
    }

    fn is_mixed_word(word: &str) -> bool {
        let digits: Vec<bool> = word.chars().map(|c| c.is_ascii_digit()).collect();
        let turns = digits.windows(2).filter(|pair| pair[0] != pair[1]).count();
        digits.len() >= Self::MIXED_LENGTH && turns >= Self::MIXED_TURNS
    }

    // None for a `%` without two hex digits, and for bytes that are no text.
    fn decoded(text: &str) -> Option<String> {
        let mut parts = text.split('%');
        let mut bytes = parts.next()?.as_bytes().to_vec();
        for part in parts {
            let hex = part
                .get(..2)
                .filter(|hex| hex.bytes().all(|b| b.is_ascii_hexdigit()))?;
            bytes.push(u8::from_str_radix(hex, 16).ok()?);
            bytes.extend_from_slice(&part.as_bytes()[2..]);
        }
        String::from_utf8(bytes).ok()
    }
}
