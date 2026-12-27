// The same four lines with each kind of line end, byte order mark and last line end.
pub struct TextCase {
    pub name: String,
    pub bytes: Vec<u8>,
    // The line end after each of the first three lines.
    pub ends: [&'static str; 3],
}

impl TextCase {
    pub const LINES: [&'static str; 4] = ["Herbs 🌿 and crème", "water the pots", "", "last line"];

    pub fn all() -> Vec<Self> {
        let endings: [(&str, [&str; 3]); 4] = [
            ("lf", ["\n", "\n", "\n"]),
            ("crlf", ["\r\n", "\r\n", "\r\n"]),
            ("mixed", ["\r\n", "\n", "\r"]),
            ("cr", ["\r", "\r", "\r"]),
        ];
        let mut cases = Vec::new();
        for (name, ends) in endings {
            for bom in [false, true] {
                for last in [false, true] {
                    let mut text = String::new();
                    if bom {
                        text.push('\u{feff}');
                    }
                    for (index, line) in Self::LINES.iter().enumerate() {
                        text.push_str(line);
                        if index < 3 {
                            text.push_str(ends[index]);
                        }
                    }
                    if last {
                        text.push_str(ends[0]);
                    }
                    cases.push(Self {
                        name: format!("{name} bom={bom} last={last}"),
                        bytes: text.into_bytes(),
                        ends,
                    });
                }
            }
        }
        cases
    }

    // The bytes with one part replaced, found by its text.
    pub fn with(&self, old: &str, new: &str) -> Vec<u8> {
        let text = String::from_utf8(self.bytes.clone()).unwrap();
        text.replacen(old, new, 1).into_bytes()
    }
}
