use std::collections::BTreeMap;

use percent_encoding::percent_decode_str;

use super::FileSet;

// The text of a note, to ask whether it names a file in any form: a link, a reference, an HTML
// address. It can say yes too often, which keeps a file that nothing uses.
pub struct NamedText {
    written: String,
    decoded: String,
    // Whether the text holds an entity that is not read here.
    unknown: bool,
}

impl NamedText {
    // Longer than the longest named entity of HTML.
    const ENTITY: usize = 40;
    // Stands for an entity that is not read here.
    const ANY: char = '\u{1}';

    pub fn new(text: &str) -> Self {
        let plain = Self::entities(text).replace('\\', "");
        Self {
            written: FileSet::loose(text),
            unknown: plain.contains(Self::ANY),
            decoded: FileSet::loose(&percent_decode_str(&plain).decode_utf8_lossy()),
        }
    }

    pub fn names(&self, file_name: &str) -> bool {
        let name = FileSet::loose(file_name);
        self.written.contains(&name)
            || self.decoded.contains(&name)
            || (self.unknown && self.names_loosely(&name))
    }

    // As `contains`, where each unread entity stands for any one or two characters of the name.
    // At least one character must be in the text as it is.
    fn names_loosely(&self, name: &str) -> bool {
        let name: Vec<char> = name.chars().collect();
        // Where in the name a match can be, and whether it has a character of the text.
        let mut open: BTreeMap<usize, bool> = BTreeMap::new();
        for character in self.decoded.chars() {
            let mut next = BTreeMap::new();
            open.insert(0, false);
            for (&at, &real) in &open {
                let steps: &[(usize, bool)] = if character == Self::ANY {
                    &[(1, false), (2, false)]
                } else if name.get(at) == Some(&character) {
                    &[(1, true)]
                } else {
                    &[]
                };
                for &(step, found) in steps {
                    if at + step <= name.len() {
                        *next.entry(at + step).or_insert(false) |= real || found;
                    }
                }
            }
            if next.get(&name.len()) == Some(&true) {
                return true;
            }
            next.remove(&name.len());
            open = next;
        }
        false
    }

    fn entities(text: &str) -> String {
        let mut parts = text.split('&');
        let mut out = parts.next().unwrap_or_default().to_string();
        for part in parts {
            let found = part
                .find(';')
                .filter(|end| *end < Self::ENTITY)
                .and_then(|end| {
                    let entity = &part[..end];
                    let named = entity.starts_with(|first: char| first.is_ascii_alphabetic())
                        && entity.chars().all(|next| next.is_ascii_alphanumeric());
                    let character = Self::entity(entity).or(named.then_some(Self::ANY))?;
                    Some((character, &part[end + 1..]))
                });
            match found {
                Some((character, rest)) => {
                    out.push(character);
                    out.push_str(rest);
                }
                None => {
                    out.push('&');
                    out.push_str(part);
                }
            }
        }
        out
    }

    fn entity(name: &str) -> Option<char> {
        match name {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => {
                let number = name.strip_prefix('#')?;
                let code = match number.strip_prefix(['x', 'X']) {
                    Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                    None => number.parse().ok()?,
                };
                char::from_u32(code)
            }
        }
    }
}
