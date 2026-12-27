use common::structs::TextEdit;
use diffy::Line;

// The edits that turn one LF text into another, line by line. A changed line keeps its line end.
pub struct TextDiff<'a> {
    lines: Vec<&'a str>,
    // The UTF-16 offset of each line, and of the end.
    offsets: Vec<u32>,
    edits: Vec<TextEdit>,
}

impl<'a> TextDiff<'a> {
    pub fn edits(old: &'a str, new: &str) -> Vec<TextEdit> {
        if old == new {
            return Vec::new();
        }
        let mut diff = Self::new(old);
        if old.is_empty() {
            diff.push(0, 0, new.to_string());
            return diff.edits;
        }
        let patch = diffy::create_patch(old, new);
        for hunk in patch.hunks() {
            let mut line = hunk.old_range().start().saturating_sub(1);
            let mut removed = 0;
            let mut added = Vec::new();
            for entry in hunk.lines() {
                match entry {
                    Line::Context(_) => {
                        diff.change(line, removed, &added);
                        line += removed + 1;
                        removed = 0;
                        added.clear();
                    }
                    Line::Delete(_) => removed += 1,
                    Line::Insert(text) => added.push(*text),
                }
            }
            diff.change(line, removed, &added);
        }
        diff.edits
    }

    fn new(old: &'a str) -> Self {
        let lines: Vec<&str> = old.split_inclusive('\n').collect();
        let mut offsets = vec![0];
        let mut offset = 0;
        for line in &lines {
            offset += Self::units(line);
            offsets.push(offset);
        }
        Self {
            lines,
            offsets,
            edits: Vec::new(),
        }
    }

    fn units(text: &str) -> u32 {
        text.encode_utf16().count() as u32
    }

    // `removed` lines from `first` give way to the lines in `added`.
    fn change(&mut self, first: usize, removed: usize, added: &[&str]) {
        let paired = removed.min(added.len());
        for (index, new) in added.iter().take(paired).enumerate() {
            let old = self.lines[first + index];
            let start = self.offsets[first + index];
            match (old.strip_suffix('\n'), new.strip_suffix('\n')) {
                (Some(old), Some(new)) => {
                    self.push(start, start + Self::units(old), new.to_string())
                }
                _ => self.push(start, start + Self::units(old), (*new).to_string()),
            }
        }
        if removed > paired {
            let start = self.offsets[first + paired];
            self.push(start, self.offsets[first + removed], String::new());
        }
        if added.len() > paired {
            let at = self.offsets[first + removed];
            self.push(at, at, added[paired..].concat());
        }
    }

    fn push(&mut self, from: u32, to: u32, insert: String) {
        self.edits.push(TextEdit { from, to, insert });
    }
}
