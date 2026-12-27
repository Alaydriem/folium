// One line of an ignore file.
pub(crate) struct IgnorePattern {
    pub line: u32,
    pub text: String,
    pub negated: bool,
    folders_only: bool,
    // A pattern with a slash is matched from the folder of its file.
    anchored: bool,
    parts: Vec<Vec<char>>,
}

impl IgnorePattern {
    pub fn parse(line: u32, raw: &str, ignore_case: bool) -> Option<Self> {
        let text = if raw.ends_with("\\ ") {
            raw
        } else {
            raw.trim_end()
        };
        if text.is_empty() || text.starts_with('#') {
            return None;
        }
        let (negated, body) = match text.strip_prefix('!') {
            Some(body) => (true, body),
            None => (false, text),
        };
        let folders_only = body.ends_with('/');
        let body = body.trim_end_matches('/');
        let anchored = body.contains('/');
        let parts = body
            .trim_start_matches('/')
            .split('/')
            .map(|part| Self::chars(part, ignore_case))
            .collect();
        Some(Self {
            line,
            text: text.to_string(),
            negated,
            folders_only,
            anchored,
            parts,
        })
    }

    // `path` is relative to the folder of the ignore file.
    pub fn matches(&self, path: &str, is_folder: bool, ignore_case: bool) -> bool {
        if self.folders_only && !is_folder {
            return false;
        }
        let names: Vec<Vec<char>> = path
            .split('/')
            .map(|name| Self::chars(name, ignore_case))
            .collect();
        if self.anchored {
            Self::parts_match(&self.parts, &names)
        } else {
            names
                .last()
                .is_some_and(|name| Self::glob(&self.parts[0], name))
        }
    }

    fn chars(text: &str, ignore_case: bool) -> Vec<char> {
        if ignore_case {
            text.to_lowercase().chars().collect()
        } else {
            text.chars().collect()
        }
    }

    fn parts_match(parts: &[Vec<char>], names: &[Vec<char>]) -> bool {
        match parts.split_first() {
            None => names.is_empty(),
            Some((part, rest)) if part.as_slice() == ['*', '*'] => (usize::from(rest.is_empty())
                ..=names.len())
                .any(|skip| Self::parts_match(rest, &names[skip..])),
            Some((part, rest)) => names.split_first().is_some_and(|(name, left)| {
                Self::glob(part, name) && Self::parts_match(rest, left)
            }),
        }
    }

    fn glob(pattern: &[char], name: &[char]) -> bool {
        match pattern.split_first() {
            None => name.is_empty(),
            Some(('*', rest)) => (0..=name.len()).any(|skip| Self::glob(rest, &name[skip..])),
            Some(('?', rest)) => !name.is_empty() && Self::glob(rest, &name[1..]),
            Some(('[', rest)) => match (rest.iter().position(|c| *c == ']'), name.split_first()) {
                (Some(end), Some((first, left))) => {
                    Self::in_class(&rest[..end], *first) && Self::glob(&rest[end + 1..], left)
                }
                _ => name.first() == Some(&'[') && Self::glob(rest, &name[1..]),
            },
            Some(('\\', rest)) if !rest.is_empty() => {
                name.first() == Some(&rest[0]) && Self::glob(&rest[1..], &name[1..])
            }
            Some((c, rest)) => name.first() == Some(c) && Self::glob(rest, &name[1..]),
        }
    }

    fn in_class(class: &[char], c: char) -> bool {
        let (negated, class) = match class.first() {
            Some('!' | '^') => (true, &class[1..]),
            _ => (false, class),
        };
        let mut found = false;
        let mut i = 0;
        while i < class.len() {
            if i + 2 < class.len() && class[i + 1] == '-' {
                found |= (class[i]..=class[i + 2]).contains(&c);
                i += 3;
            } else {
                found |= class[i] == c;
                i += 1;
            }
        }
        found != negated
    }
}
