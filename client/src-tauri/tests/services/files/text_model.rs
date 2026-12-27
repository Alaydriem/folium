use common::structs::TextEdit;

// The simple model: the edits on the document text, the last one first.
pub struct Model;

impl Model {
    pub fn apply(text: &str, edits: &[TextEdit]) -> String {
        let mut units: Vec<u16> = text.encode_utf16().collect();
        for edit in edits.iter().rev() {
            units.splice(
                edit.from as usize..edit.to as usize,
                edit.insert.encode_utf16(),
            );
        }
        String::from_utf16(&units).unwrap()
    }

    pub fn normal(text: &str) -> String {
        text.replace("\r\n", "\n").replace('\r', "\n")
    }

    // How many bytes of `raw` hold the first `units` units of the document text.
    pub fn bytes_before(raw: &str, units: u32) -> usize {
        let mut seen = 0;
        let mut at = 0;
        while seen < units {
            if raw[at..].starts_with("\r\n") {
                at += 2;
                seen += 1;
            } else {
                let character = raw[at..].chars().next().unwrap();
                at += character.len_utf8();
                seen += character.len_utf16() as u32;
            }
        }
        at
    }
}
