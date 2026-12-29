use std::fs;
use std::io;
use std::path::Path;

use super::NamedSigns;
use crate::services::files::FileRetry;

// The words that a person reads on an HTML artifact. The page is hostile input: it is never run,
// and it is gone over once from its start to its end, without recursion.
pub struct PageText<'a> {
    html: &'a str,
    // Always on the edge of a character.
    at: usize,
    title: String,
    body: String,
    // What is to stand before the next letter of the body.
    gap: Option<char>,
    // How many of each are open: templates, drawings, and in a drawing its labels and the parts
    // that nobody sees.
    templates: u32,
    drawings: u32,
    labels: u32,
    unseen: u32,
    in_head: bool,
}

impl<'a> PageText<'a> {
    // A larger file is found by its name only.
    pub const LARGEST: u64 = 16 * 1024 * 1024;

    // Their content is code, and a tag in it is not one.
    const CODE: [&'static str; 3] = ["script", "style", "noscript"];
    // What a drawing holds that is not drawn.
    const UNSEEN: [&'static str; 4] = ["defs", "desc", "metadata", "title"];
    // What can stand in a head. Any other element ends it.
    const HEAD: [&'static str; 8] = [
        "base", "link", "meta", "noscript", "script", "style", "template", "title",
    ];
    const BLOCKS: [&'static str; 43] = [
        "address",
        "article",
        "aside",
        "blockquote",
        "body",
        "br",
        "caption",
        "center",
        "dd",
        "details",
        "dialog",
        "div",
        "dl",
        "dt",
        "fieldset",
        "figcaption",
        "figure",
        "footer",
        "form",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "header",
        "hr",
        "html",
        "legend",
        "li",
        "main",
        "menu",
        "nav",
        "ol",
        "option",
        "p",
        "pre",
        "section",
        "summary",
        "table",
        "tr",
        "ul",
        "tfoot",
    ];
    // The longest sign that is read, without `&` and `;`.
    const LONGEST_SIGN: usize = 10;

    // The text of the page in `file`. None for one that is too large.
    pub fn read(file: &Path) -> io::Result<Option<String>> {
        if fs::metadata(file)?.len() > Self::LARGEST {
            return Ok(None);
        }
        Ok(Some(Self::of_bytes(&FileRetry::read(file)?)))
    }

    // As `of`, for a file that may hold bytes that are no text. Some tools write UTF-16, which the
    // byte order mark at the start tells.
    pub fn of_bytes(bytes: &[u8]) -> String {
        let unit: fn([u8; 2]) -> u16 = match bytes {
            [0xff, 0xfe, ..] => u16::from_le_bytes,
            [0xfe, 0xff, ..] => u16::from_be_bytes,
            _ => return Self::of(&String::from_utf8_lossy(bytes)),
        };
        let units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|pair| unit([pair[0], pair[1]]))
            .collect();
        Self::of(&String::from_utf16_lossy(&units))
    }

    // The title first, then the text: one space between words, a new line after each block.
    pub fn of(html: &str) -> String {
        let mut page = PageText {
            html: html.strip_prefix('\u{feff}').unwrap_or(html),
            at: 0,
            title: String::new(),
            body: String::new(),
            gap: None,
            templates: 0,
            drawings: 0,
            labels: 0,
            unseen: 0,
            in_head: false,
        };
        page.scan();
        let mut text = page.title;
        if !text.is_empty() && !page.body.is_empty() {
            text.push('\n');
        }
        text.push_str(&page.body);
        text
    }

    fn scan(&mut self) {
        let html = self.html;
        while self.at < html.len() {
            let rest = &html[self.at..];
            let text_ends = rest.find('<').unwrap_or(rest.len());
            if text_ends > 0 {
                self.show(&rest[..text_ends]);
                self.at += text_ends;
                continue;
            }
            self.markup();
        }
    }

    // At a `<`.
    fn markup(&mut self) {
        let rest = &self.html.as_bytes()[self.at..];
        match rest.get(1).copied() {
            Some(b'!') if rest.starts_with(b"<!--") => self.skip_past(2, "-->"),
            Some(b'!' | b'?') => self.skip_past(2, ">"),
            Some(b'/') => match rest.get(2).copied() {
                Some(letter) if letter.is_ascii_alphabetic() => self.tag(2),
                Some(_) => self.skip_past(2, ">"),
                None => self.literal(),
            },
            Some(letter) if letter.is_ascii_alphabetic() => self.tag(1),
            _ => self.literal(),
        }
    }

    // A `<` that starts no tag.
    fn literal(&mut self) {
        self.show("<");
        self.at += 1;
    }

    // Everything up to the end of the first `end`, or all the rest when there is none.
    fn skip_past(&mut self, from: usize, end: &str) {
        let from = self.at + from;
        let found = self.html.get(from..).and_then(|rest| rest.find(end));
        self.at = found.map_or(self.html.len(), |at| from + at + end.len());
    }

    // A start or end tag whose name begins `from` bytes on.
    fn tag(&mut self, from: usize) {
        let html = self.html;
        let bytes = html.as_bytes();
        let start = self.at + from;
        let length = bytes[start..]
            .iter()
            .position(|byte| Self::ends_name(*byte))
            .unwrap_or(bytes.len() - start);
        let name = html[start..start + length].to_ascii_lowercase();
        let Some(after) = Self::tag_end(bytes, start + length) else {
            // Cut off inside the tag.
            self.at = bytes.len();
            return;
        };
        self.at = after;
        let closes = from == 2;
        let empty = bytes[after - 2] == b'/';
        let name = name.as_str();

        if self.is_shown() {
            if Self::BLOCKS.contains(&name) {
                self.gap = Some('\n');
            } else if name == "td" || name == "th" {
                self.gap.get_or_insert(' ');
            }
        }
        if name == "head" {
            self.in_head = !closes;
        } else if !closes && !Self::HEAD.contains(&name) {
            self.in_head = false;
        }

        if name == "svg" {
            Self::count(&mut self.drawings, closes, empty);
            // What was left open in a drawing ends with it.
            if self.drawings == 0 {
                self.labels = 0;
                self.unseen = 0;
            }
        } else if name == "template" {
            Self::count(&mut self.templates, closes, empty);
        } else if !closes && Self::CODE.contains(&name) {
            // In a drawing an element can close itself, and then it has no end tag to look for.
            if !(empty && self.drawings > 0) {
                self.skip_element(name);
            }
        } else if self.drawings > 0 {
            self.drawn(name, closes, empty);
        } else if !closes && name == "title" && self.templates == 0 {
            self.read_title();
        }
    }

    // An element inside a drawing. Each label stands on its own line.
    fn drawn(&mut self, name: &str, closes: bool, empty: bool) {
        if Self::UNSEEN.contains(&name) {
            Self::count(&mut self.unseen, closes, empty);
        } else if name == "text" && self.templates == 0 && self.unseen == 0 {
            Self::count(&mut self.labels, closes, empty);
            self.gap = Some('\n');
        }
    }

    fn count(open: &mut u32, closes: bool, empty: bool) {
        if closes {
            *open = open.saturating_sub(1);
        } else if !empty {
            *open += 1;
        }
    }

    // Whether the text at this place is one that a person reads.
    fn is_shown(&self) -> bool {
        self.templates == 0 && (self.drawings == 0 || (self.labels > 0 && self.unseen == 0))
    }

    fn ends_name(byte: u8) -> bool {
        byte.is_ascii_whitespace() || byte == b'/' || byte == b'>'
    }

    // The byte after the `>` of the tag. A `>` in a quoted value does not end it.
    fn tag_end(bytes: &[u8], from: usize) -> Option<usize> {
        let mut quote = None;
        let mut value_starts = false;
        for (at, byte) in bytes.iter().enumerate().skip(from) {
            match quote {
                Some(open) if *byte == open => quote = None,
                Some(_) => {}
                None => match byte {
                    b'>' => return Some(at + 1),
                    b'=' => value_starts = true,
                    b'"' | b'\'' if value_starts => {
                        quote = Some(*byte);
                        value_starts = false;
                    }
                    byte if byte.is_ascii_whitespace() => {}
                    _ => value_starts = false,
                },
            }
        }
        None
    }

    // Where the end tag of `name` starts, from here on.
    fn closing(&self, name: &str) -> Option<usize> {
        let bytes = self.html.as_bytes();
        self.html[self.at..]
            .match_indices("</")
            .map(|(at, _)| self.at + at)
            .find(|at| {
                let after = at + 2 + name.len();
                bytes
                    .get(at + 2..after)
                    .is_some_and(|found| found.eq_ignore_ascii_case(name.as_bytes()))
                    && bytes.get(after).is_some_and(|byte| Self::ends_name(*byte))
            })
    }

    // To the end tag, or to the end of the page when the element is never closed.
    fn skip_element(&mut self, name: &str) {
        self.at = self.closing(name).unwrap_or(self.html.len());
    }

    // A title holds no tags. Only the first one counts.
    fn read_title(&mut self) {
        let rest = &self.html[self.at..];
        let (end, resume) = match self.closing("title") {
            Some(end) => (end - self.at, end),
            None => (rest.find('<').unwrap_or(rest.len()), self.html.len()),
        };
        if self.title.is_empty() {
            let mut gap = None;
            Self::write(&mut self.title, &mut gap, &rest[..end]);
        }
        self.at = resume;
    }

    fn show(&mut self, text: &str) {
        if self.is_shown() && !self.in_head {
            Self::write(&mut self.body, &mut self.gap, text);
        }
    }

    // Puts text without tags on the end of `out`, with its signs read.
    fn write(out: &mut String, gap: &mut Option<char>, mut text: &str) {
        while let Some(first) = text.chars().next() {
            let (letter, length) = match Self::sign(text) {
                Some(sign) => sign,
                None => (first, first.len_utf8()),
            };
            text = &text[length..];
            if letter.is_whitespace() {
                gap.get_or_insert(' ');
                continue;
            }
            if let Some(gap) = gap.take()
                && !out.is_empty()
            {
                out.push(gap);
            }
            out.push(letter);
        }
    }

    // The letter of a sign at the start of `text`, and how many bytes the sign takes.
    fn sign(text: &str) -> Option<(char, usize)> {
        let inside = text.strip_prefix('&')?;
        let length = inside
            .bytes()
            .take(Self::LONGEST_SIGN + 1)
            .position(|byte| byte == b';')?;
        let name = &inside[..length];
        let letter = match name.strip_prefix('#') {
            None => NamedSigns::letter(name)?,
            Some(number) => {
                let (digits, base) = match number.strip_prefix(['x', 'X']) {
                    Some(digits) => (digits, 16),
                    None => (number, 10),
                };
                if !digits.chars().all(|digit| digit.is_digit(base)) {
                    return None;
                }
                let value = u32::from_str_radix(digits, base).ok()?;
                char::from_u32(value).filter(|letter| *letter != '\0')?
            }
        };
        Some((letter, length + 2))
    }
}
