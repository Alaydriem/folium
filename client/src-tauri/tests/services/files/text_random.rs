use common::structs::TextEdit;

use super::fixture::Fixture;

// A small generator with a fixed seed, so a failure can be run again.
pub struct Random(u64);

impl Random {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }

    const PARTS: [&'static str; 12] = [
        "a", "word", " ", "é", "crème", "🌿", "e\u{301}", "\n", "\n", "\r\n", "\r", "#",
    ];

    pub fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % limit as u64) as usize
    }

    pub fn text(&mut self, parts: usize) -> String {
        (0..self.below(parts))
            .map(|_| Self::PARTS[self.below(Self::PARTS.len())])
            .collect()
    }

    // Sorted edits that do not overlap, on character borders of the document text.
    pub fn edits(&mut self, text: &str) -> Vec<TextEdit> {
        let mut borders = vec![0u32];
        let mut units = 0;
        for character in text.chars() {
            units += character.len_utf16() as u32;
            borders.push(units);
        }
        let mut picked: Vec<usize> = (0..self.below(4) * 2)
            .map(|_| self.below(borders.len()))
            .collect();
        picked.sort_unstable();
        picked
            .chunks_exact(2)
            .map(|pair| {
                let insert = self.text(5).replace("\r\n", "\n").replace('\r', "\n");
                Fixture::edit(borders[pair[0]], borders[pair[1]], &insert)
            })
            .collect()
    }
}
