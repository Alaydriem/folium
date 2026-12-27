// Walks a text on disk and counts the UTF-16 units of the editor's text, where each line end is one
// unit.
pub struct TextCursor<'a> {
    text: &'a str,
    byte: usize,
    unit: u32,
    last_break: Option<&'static str>,
}

impl<'a> TextCursor<'a> {
    pub fn new(text: &'a str) -> Self {
        Self {
            text,
            byte: 0,
            unit: 0,
            last_break: None,
        }
    }

    pub fn break_at(text: &str, byte: usize) -> Option<&'static str> {
        let rest = &text[byte..];
        ["\r\n", "\n", "\r"]
            .into_iter()
            .find(|end| rest.starts_with(end))
    }

    pub fn first_break(text: &str) -> Option<&'static str> {
        text.find(['\r', '\n'])
            .and_then(|byte| Self::break_at(text, byte))
    }

    // The line end that was passed last.
    pub fn last_break(&self) -> Option<&'static str> {
        self.last_break
    }

    // The byte position of `unit`. It only goes forward.
    pub fn advance(&mut self, unit: u32) -> Result<usize, anyhow::Error> {
        while self.unit < unit {
            if let Some(end) = Self::break_at(self.text, self.byte) {
                self.byte += end.len();
                self.unit += 1;
                self.last_break = Some(end);
            } else if let Some(character) = self.text[self.byte..].chars().next() {
                self.byte += character.len_utf8();
                self.unit += character.len_utf16() as u32;
            } else {
                anyhow::bail!("an edit goes past the end of the text");
            }
        }
        if self.unit > unit {
            anyhow::bail!("an edit starts or ends inside a character");
        }
        Ok(self.byte)
    }
}
