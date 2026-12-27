// The text of the `<title>` of a page.
pub struct PageTitle;

impl PageTitle {
    const LENGTH: usize = 200;

    // `start` is the first part of the file.
    pub fn of(start: &[u8]) -> Option<String> {
        let text = String::from_utf8_lossy(start);
        // Byte for byte the same length as `text`, so a place in one is a place in the other.
        let lower = text.to_ascii_lowercase();
        // A title of a drawing in the body is not the title of the page.
        let head = &lower[..lower.find("<body").unwrap_or(lower.len())];
        let open = head.find("<title")?;
        if !head[open + 6..].starts_with(|c: char| c == '>' || c.is_ascii_whitespace()) {
            return None;
        }
        let from = open + head[open..].find('>')? + 1;
        let to = from + head[from..].find("</title")?;
        let title = Self::decoded(&text[from..to]);
        let words: Vec<&str> = title.split_whitespace().collect();
        let title: String = words.join(" ").chars().take(Self::LENGTH).collect();
        (!title.is_empty()).then_some(title)
    }

    fn decoded(text: &str) -> String {
        let mut out = String::new();
        let mut rest = text;
        while let Some(at) = rest.find('&') {
            out.push_str(&rest[..at]);
            rest = &rest[at..];
            let entity = rest
                .find(';')
                .filter(|end| *end <= 10)
                .and_then(|end| Some((Self::entity(&rest[1..end])?, end)));
            match entity {
                Some((character, end)) => {
                    out.push(character);
                    rest = &rest[end + 1..];
                }
                None => {
                    out.push('&');
                    rest = &rest[1..];
                }
            }
        }
        out.push_str(rest);
        out
    }

    fn entity(name: &str) -> Option<char> {
        match name {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            "ndash" => Some('\u{2013}'),
            "mdash" => Some('\u{2014}'),
            "middot" => Some('\u{b7}'),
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
