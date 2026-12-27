// Takes the user name and password out of every address in a text.
pub(crate) struct Redactor;

impl Redactor {
    pub fn clean(text: &str) -> String {
        let mut out = String::with_capacity(text.len());
        let mut rest = text;
        while let Some(at) = rest.find("://") {
            let (head, tail) = rest.split_at(at + 3);
            out.push_str(head);
            let end = tail
                .find(|c: char| c == '/' || c.is_whitespace() || c == '\'' || c == '"')
                .unwrap_or(tail.len());
            match tail[..end].rfind('@') {
                Some(user_end) => {
                    out.push_str("***");
                    rest = &tail[user_end..];
                }
                None => rest = tail,
            }
        }
        out.push_str(rest);
        out
    }

    // Whether a user name is in fact a token.
    pub fn looks_like_token(user: &str) -> bool {
        ["ghp_", "gho_", "ghu_", "ghs_", "github_pat_", "glpat-"]
            .iter()
            .any(|start| user.starts_with(start))
            || Self::too_long_for_a_name(user)
    }

    // Many hosts make tokens with no prefix: long, of letters and digits.
    fn too_long_for_a_name(user: &str) -> bool {
        user.len() >= 32
            && user.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
            && user.bytes().any(|b| b.is_ascii_digit())
    }

    // An HTTP address without its user part, and the user part taken apart.
    pub fn split(url: &str) -> (String, Option<String>, Option<String>) {
        let Some((scheme, rest)) = url.split_once("://") else {
            return (url.to_string(), None, None);
        };
        if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
            return (url.to_string(), None, None);
        }
        let end = rest.find('/').unwrap_or(rest.len());
        let Some(at) = rest[..end].rfind('@') else {
            return (url.to_string(), None, None);
        };
        let user_part = &rest[..at];
        let (user, password) = match user_part.split_once(':') {
            Some((user, password)) => (user, Some(password)),
            None => (user_part, None),
        };
        let decode = |s: &str| {
            percent_encoding::percent_decode_str(s)
                .decode_utf8_lossy()
                .into_owned()
        };
        (
            format!("{scheme}://{}", &rest[at + 1..]),
            Some(decode(user)),
            password.map(decode),
        )
    }
}
